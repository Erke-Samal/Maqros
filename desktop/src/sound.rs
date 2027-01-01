// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Gives the recordings of audiobooks to the <audio> of the page, over an address only this device can reach.
//! Tauri's own protocol would hold a whole recording in memory, and an answer that is cut short breaks M4B.
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::ops::Range;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

const AT_ONCE: usize = 32;
const MAX_HEAD: usize = 16 * 1024;
const PIECE: usize = 64 * 1024;
/// For the whole question. The answer has no limit: a player on pause can leave it half read for hours.
const PATIENCE: Duration = Duration::from_secs(5);

pub struct Sound {
    port: u16,
    secret: String,
}

impl Sound {
    /// `find` gives the file of a part of a book. It works until the program ends.
    pub fn start(find: impl Fn(&str, usize) -> Option<PathBuf> + Send + Sync + 'static) -> io::Result<Self> {
        let mut secret = [0; 32];
        getrandom::fill(&mut secret).map_err(io::Error::other)?;
        let secret: String = secret.iter().map(|byte| format!("{byte:02x}")).collect();
        let listener = TcpListener::bind(("127.0.0.1", 0))?;
        let sound = Self { port: listener.local_addr()?.port(), secret: secret.clone() };
        let shared = Arc::new((secret, find));
        std::thread::Builder::new().name("sound".into()).spawn(move || {
            loop {
                let Ok((mut stream, _)) = listener.accept() else {
                    std::thread::sleep(Duration::from_millis(100)); // no free files, it can pass
                    continue;
                };
                // every thread holds one more link to it
                if Arc::strong_count(&shared) > AT_ONCE {
                    drop(refuse(&mut stream, "503 Service Unavailable", ""));
                    continue;
                }
                let shared = shared.clone();
                // no thread = the connection closes and the player asks again
                drop(std::thread::Builder::new().spawn(move || {
                    let (secret, find) = &*shared;
                    drop(answer(&mut stream, secret, find)); // the player left, it does so all the time
                }));
            }
        })?;
        Ok(sound)
    }

    pub fn address(&self, id: &str, part: usize) -> String {
        format!("http://127.0.0.1:{}/{}/{id}/{part}", self.port, self.secret)
    }
}

fn refuse(stream: &mut TcpStream, status: &str, more: &str) -> io::Result<()> {
    write!(stream, "HTTP/1.1 {status}\r\n{more}Content-Length: 0\r\nConnection: close\r\n\r\n")
}

/// Everything up to the empty line, None = it is too long.
fn read_head(stream: &mut TcpStream) -> io::Result<Option<String>> {
    let end = Instant::now() + PATIENCE;
    let (mut head, mut piece) = (Vec::new(), [0; 1024]);
    while !head.windows(4).any(|four| four == b"\r\n\r\n") {
        if head.len() > MAX_HEAD {
            return Ok(None);
        }
        let left = end.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Err(io::ErrorKind::TimedOut.into());
        }
        stream.set_read_timeout(Some(left))?;
        match stream.read(&mut piece)? {
            0 => return Err(io::ErrorKind::UnexpectedEof.into()),
            count => head.extend_from_slice(&piece[..count]),
        }
    }
    Ok(Some(String::from_utf8_lossy(&head).into_owned()))
}

fn answer(stream: &mut TcpStream, secret: &str, find: &impl Fn(&str, usize) -> Option<PathBuf>) -> io::Result<()> {
    let Some(head) = read_head(stream)? else {
        refuse(stream, "431 Request Header Fields Too Large", "")?;
        // closing with unread bytes would take the answer away too
        stream.shutdown(Shutdown::Write)?;
        stream.set_read_timeout(Some(Duration::from_secs(1)))?;
        io::copy(&mut stream.take(MAX_HEAD as u64 * 4), &mut io::sink())?;
        return Ok(());
    };
    let mut lines = head.split("\r\n");
    let mut first = lines.next().unwrap_or_default().split(' ');
    let (method, path) = (first.next().unwrap_or_default(), first.next().unwrap_or_default());
    if !["GET", "HEAD"].contains(&method) {
        return refuse(stream, "405 Method Not Allowed", "Allow: GET, HEAD\r\n");
    }
    let Some((path, mut file)) = open(path, secret, find) else { return refuse(stream, "404 Not Found", "") };
    let size = file.metadata()?.len();
    let asked = lines.filter_map(|line| line.split_once(':')).find(|(name, _)| name.eq_ignore_ascii_case("range"));
    let range = match asked.and_then(|(_, range)| read_range(range.trim(), size)) {
        Some(range) if range.is_empty() => {
            return refuse(stream, "416 Range Not Satisfiable", &format!("Content-Range: bytes */{size}\r\n"));
        }
        range => range,
    };
    let (status, place) = match &range {
        Some(range) => {
            ("206 Partial Content", format!("Content-Range: bytes {}-{}/{size}\r\n", range.start, range.end - 1))
        }
        None => ("200 OK", String::new()),
    };
    let range = range.unwrap_or(0..size);
    let kind = if path.extension().is_some_and(|ending| ending == "mp3") { "audio/mpeg" } else { "audio/mp4" };
    write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\n{place}Accept-Ranges: bytes\r\n\
         Access-Control-Allow-Origin: *\r\nX-Content-Type-Options: nosniff\r\nCache-Control: no-store\r\n\
         Connection: close\r\n\r\n",
        range.end - range.start
    )?;
    if method == "HEAD" {
        return Ok(());
    }
    file.seek(SeekFrom::Start(range.start))?;
    let mut left = file.take(range.end - range.start);
    let mut piece = vec![0; PIECE];
    loop {
        match left.read(&mut piece)? {
            0 => return Ok(()),
            count => stream.write_all(&piece[..count])?,
        }
    }
}

/// `/<secret>/<book>/<part>`
fn open(path: &str, secret: &str, find: &impl Fn(&str, usize) -> Option<PathBuf>) -> Option<(PathBuf, File)> {
    let mut names = path.strip_prefix('/')?.split('/');
    if names.next()? != secret {
        return None;
    }
    let (id, part) = (names.next()?, names.next()?.parse().ok()?);
    if names.next().is_some() {
        return None;
    }
    let path = find(id, part)?;
    let file = File::open(&path).ok().filter(|_| Path::is_file(&path))?;
    Some((path, file))
}

/// None = the whole file, an empty range = there is nothing at this place.
fn read_range(range: &str, size: u64) -> Option<Range<u64>> {
    let (from, to) = range.strip_prefix("bytes=")?.split_once('-')?;
    if from.is_empty() {
        let last: u64 = to.parse().ok()?;
        return Some(size.saturating_sub(last)..size);
    }
    let from: u64 = from.parse().ok()?;
    let to = if to.is_empty() { u64::MAX } else { to.parse().ok()? };
    if to < from {
        return None;
    }
    Some(from.min(size)..to.saturating_add(1).min(size))
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Answer {
        status: u16,
        head: String,
        body: Vec<u8>,
    }

    impl Answer {
        fn has(&self, line: &str) -> bool {
            self.head.lines().any(|other| other.eq_ignore_ascii_case(line))
        }
    }

    fn bytes(count: usize) -> Vec<u8> {
        (0..count).map(|i| (i % 251) as u8).collect()
    }

    /// Part 0 = m4b, part 1 = mp3, part 2 = a file that is gone, part 3 = a big one.
    fn sound() -> (tempfile::TempDir, Sound) {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("0.m4b"), bytes(1000)).unwrap();
        std::fs::write(dir.path().join("1.mp3"), bytes(200_000)).unwrap();
        std::fs::write(dir.path().join("3.mp3"), bytes(20_000_000)).unwrap();
        let path = dir.path().to_owned();
        let find = move |id: &str, part: usize| {
            let name = ["0.m4b", "1.mp3", "2.mp3", "3.mp3"].get(part).filter(|_| id == "book")?;
            Some(path.join(name))
        };
        (dir, Sound::start(find).unwrap())
    }

    fn connect(sound: &Sound) -> TcpStream {
        let stream = TcpStream::connect(("127.0.0.1", sound.port)).unwrap();
        stream.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
        stream
    }

    fn send(sound: &Sound, method: &str, path: &str, more: &str) -> Answer {
        let mut stream = connect(sound);
        write!(stream, "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1\r\n{more}\r\n").unwrap();
        let mut all = Vec::new();
        stream.read_to_end(&mut all).unwrap();
        let end = all.windows(4).position(|four| four == b"\r\n\r\n").expect("an answer with a head");
        let head = String::from_utf8(all[..end].to_vec()).unwrap();
        let status = head.split(' ').nth(1).unwrap().parse().unwrap();
        Answer { status, head, body: all[end + 4..].to_vec() }
    }

    fn get(sound: &Sound, part: usize, more: &str) -> Answer {
        send(sound, "GET", &format!("/{}/book/{part}", sound.secret), more)
    }

    #[test]
    fn whole() {
        let (_dir, sound) = sound();
        let answer = get(&sound, 0, "");
        assert_eq!((answer.status, answer.body.clone()), (200, bytes(1000)));
        assert!(answer.has("Content-Length: 1000") && answer.has("Accept-Ranges: bytes"), "{}", answer.head);
        // the page makes a quiet recording louder, the browser asks for this line then
        assert!(answer.has("Content-Type: audio/mp4") && answer.has("Access-Control-Allow-Origin: *"));
        let answer = get(&sound, 1, "");
        assert!(answer.has("Content-Type: audio/mpeg") && answer.body == bytes(200_000));
        let head = send(&sound, "HEAD", &format!("/{}/book/0", sound.secret), "");
        assert!(head.status == 200 && head.has("Content-Length: 1000") && head.body.is_empty());
    }

    #[test]
    fn a_range() {
        let (_dir, sound) = sound();
        let some = get(&sound, 0, "Range: bytes=10-19\r\n");
        assert_eq!((some.status, some.body.as_slice()), (206, &bytes(1000)[10..20]));
        assert!(some.has("Content-Range: bytes 10-19/1000") && some.has("Content-Length: 10"), "{}", some.head);
        // to the end, however long it is: a shorter answer breaks the sound
        let open = get(&sound, 1, "range: bytes=10-\r\n");
        assert!(open.status == 206 && open.body == bytes(200_000)[10..]);
        let last = get(&sound, 0, "Range: bytes=-5\r\n");
        assert_eq!((last.status, last.body.as_slice()), (206, &bytes(1000)[995..]));
        let over = get(&sound, 0, "Range: bytes=990-5000\r\n");
        assert!(over.status == 206 && over.has("Content-Range: bytes 990-999/1000"), "{}", over.head);
        for wrong in ["bytes=1000-", "bytes=-0"] {
            let answer = get(&sound, 0, &format!("Range: {wrong}\r\n"));
            assert!(answer.status == 416 && answer.has("Content-Range: bytes */1000"), "{wrong}: {}", answer.head);
        }
        // what is not understood is as if it was not asked
        for strange in ["bytes=9-1", "bytes=1-2,5-6", "pages=1-2", "bytes=x-"] {
            assert_eq!(get(&sound, 0, &format!("Range: {strange}\r\n")).status, 200, "{strange}");
        }
    }

    #[test]
    fn strangers_get_nothing() {
        let (_dir, sound) = sound();
        assert!(sound.secret.len() == 64 && sound.address("book", 0).contains(&sound.secret));
        let secret = &sound.secret;
        for path in ["/wrong/book/0", "//book/0", "/", &format!("/{secret}/../x"), &format!("/{secret}/other/0")] {
            assert_eq!(send(&sound, "GET", path, "").status, 404, "{path}");
        }
        assert_eq!(send(&sound, "GET", &format!("/{secret}/book/0/1"), "").status, 404);
        assert_eq!(send(&sound, "POST", &format!("/{secret}/book/0"), "").status, 405);
        assert_eq!(get(&sound, 0, &format!("X: {}\r\n", "x".repeat(20_000))).status, 431);
    }

    #[test]
    fn a_file_that_is_gone() {
        let (_dir, sound) = sound();
        assert_eq!(get(&sound, 2, "").status, 404);
        assert_eq!(get(&sound, 0, "").status, 200);
    }

    #[test]
    fn the_player_leaves_in_the_middle() {
        let (_dir, sound) = sound();
        for _ in 0..100 {
            let mut stream = connect(&sound);
            write!(stream, "GET /{}/book/3 HTTP/1.1\r\n\r\n", sound.secret).unwrap();
            stream.read_exact(&mut [0; 1024]).unwrap();
            drop(stream);
            let start = Instant::now();
            while get(&sound, 0, "").status != 200 {
                assert!(start.elapsed() < Duration::from_secs(5), "the places of those who left are free again");
                std::thread::sleep(Duration::from_millis(10));
            }
        }
    }

    #[test]
    fn too_many_at_once() {
        let (_dir, sound) = sound();
        let waiting: Vec<TcpStream> = (0..32).map(|_| connect(&sound)).collect();
        let mut late = connect(&sound);
        let mut answer = String::new();
        late.read_to_string(&mut answer).unwrap();
        assert!(answer.starts_with("HTTP/1.1 503"), "{answer}");
        drop(waiting);
        let start = Instant::now();
        while get(&sound, 0, "").status != 200 {
            assert!(start.elapsed() < Duration::from_secs(5));
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    #[test]
    fn a_silent_one_is_sent_away() {
        let (_dir, sound) = sound();
        let mut silent = connect(&sound);
        let start = Instant::now();
        for _ in 0..3 {
            let _ = silent.write_all(b"G"); // a letter now and then does not help
            std::thread::sleep(Duration::from_secs(1));
        }
        drop(silent.read_to_end(&mut Vec::new()));
        assert!(start.elapsed() < Duration::from_secs(8), "{:?}", start.elapsed());
    }
}
