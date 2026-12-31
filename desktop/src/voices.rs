// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Voices that the reader downloads once. After that they speak without internet, and no text leaves the device.
//!
//! The page can not name an address: it knows only the ids of this list, and every file has a known checksum.
use crate::loads::{Loads, Remote, lock};
use maqros_core::{Error, Result};
use rodio::buffer::SamplesBuffer;
use rodio::{DeviceSinkBuilder, MixerDeviceSink, Player};
use serde::Serialize;
use sherpa_onnx::{GenerationConfig, OfflineTts, OfflineTtsConfig};
use std::fs::{self, File};
use std::io::Write;
use std::num::NonZero;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

const HOME: &str = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/";
/// GitHub keeps the files themselves on another site.
const SITES: [&str; 3] = ["github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"];
const LOOK_EVERY: Duration = Duration::from_millis(10);
const REST_AFTER: Duration = Duration::from_secs(120);
const THREADS: i32 = 2;
const SOUNDS: &str = "espeak-ng-data"; // how words are read, the same for all voices

struct Kind {
    id: &'static str,
    lang: &'static str,
    name: &'static str,
    license: &'static str,
    file: Remote,
}

/// Only voices with a free license that speak faster than a usual computer plays them.
const KINDS: [Kind; 6] = [
    Kind {
        id: "raya",
        lang: "kk",
        name: "Raya",
        license: "CC BY 4.0, ISSAI",
        file: Remote {
            name: "vits-piper-kk_KZ-raya-x_low.tar.bz2",
            bytes: 26_497_880,
            sha256: "fce067c8c078d96586fba3a429b1acbf7911a1248b04eebfebab2cf110966ce0",
        },
    },
    Kind {
        id: "iseke",
        lang: "kk",
        name: "Iseke",
        license: "CC BY 4.0, ISSAI",
        file: Remote {
            name: "vits-piper-kk_KZ-iseke-x_low.tar.bz2",
            bytes: 26_517_675,
            sha256: "1a995dd9a0e0760942af5c7a3d84a688344ddb17dc51e95942848f855c9347eb",
        },
    },
    Kind {
        id: "denis",
        lang: "ru",
        name: "Denis",
        license: "CC0",
        file: Remote {
            name: "vits-piper-ru_RU-denis-medium.tar.bz2",
            bytes: 67_190_991,
            sha256: "efa4c18e0b5e32b81d1b6df36b9d312831e5d545200e27848ef926a4cd930300",
        },
    },
    Kind {
        id: "dmitri",
        lang: "ru",
        name: "Dmitri",
        license: "CC0",
        file: Remote {
            name: "vits-piper-ru_RU-dmitri-medium.tar.bz2",
            bytes: 67_188_551,
            sha256: "c86d0803737de13d441923ff3b3f309482fab8d7af3ec85949942809eb9a3660",
        },
    },
    Kind {
        id: "linda",
        lang: "en",
        name: "Linda",
        license: "public domain",
        file: Remote {
            name: "vits-piper-en_US-ljspeech-medium.tar.bz2",
            bytes: 67_169_893,
            sha256: "3dfb4b759d8be032a4903a9538d128b0fda2a06ab1de6cbc2d93a97e2dd83dba",
        },
    },
    Kind {
        id: "norman",
        lang: "en",
        name: "Norman",
        license: "public domain",
        file: Remote {
            name: "vits-piper-en_US-norman-medium.tar.bz2",
            bytes: 67_203_672,
            sha256: "1f32065d480abe9abc7c7f91442125d0b34c1cc065d1e600466cac408eabf3b8",
        },
    },
];

fn kind(id: &str) -> Result<&'static Kind> {
    KINDS.iter().find(|kind| kind.id == id).ok_or_else(|| Error::new(404, "there is no such voice"))
}

#[derive(Serialize)]
pub struct VoiceInfo {
    id: &'static str,
    lang: &'static str,
    name: &'static str,
    license: &'static str,
    bytes: u64,
    has: bool,
    /// So many bytes are here already, None = nobody downloads it now.
    got: Option<u64>,
}

struct Sound {
    samples: Vec<f32>,
    rate: u32,
}

/// The voice that spoke last stays in memory, together with the sentence that will be asked next.
struct Engine {
    id: &'static str,
    tts: OfflineTts,
    ready: Option<(String, f32, Vec<Sound>)>,
}

impl Engine {
    fn open(dir: &Path, id: &'static str) -> Result<Self> {
        let broken = || Error::new(500, "the voice does not open, delete it and download it again");
        let path = |name: &str| dir.join(id).join(name).to_string_lossy().into_owned();
        let mut config = OfflineTtsConfig::default();
        config.model.vits.model = Some(path("model.onnx"));
        config.model.vits.tokens = Some(path("tokens.txt"));
        config.model.num_threads = THREADS;
        if !phonemes::open(&dir.join(SOUNDS)) {
            return Err(broken());
        }
        let tts = OfflineTts::create(&config).ok_or_else(broken)?;
        Ok(Engine { id, tts, ready: None })
    }

    /// The sound of one sentence, with a short breath after it. No codes = only the breath.
    fn make(&self, codes: Vec<i32>, speed: f32) -> Result<Sound> {
        let mut sound = Sound { samples: Vec::new(), rate: 22_050 };
        if !codes.is_empty() {
            let config = GenerationConfig { speed, phoneme_codepoints: Some(vec![codes]), ..Default::default() };
            let made = self.tts.generate_with_config("", &config, None::<fn(&[f32], f32) -> bool>);
            let made = made.ok_or_else(unread)?;
            sound = Sound {
                samples: made.samples().to_vec(),
                rate: u32::try_from(made.sample_rate()).map_err(|_| unread())?,
            };
        }
        sound.samples.resize(sound.samples.len() + sound.rate as usize / 6, 0.0);
        Ok(sound)
    }

    /// A long text sounds after its first sentence is made. `hear` answers false when it is time to stop.
    fn read(&self, text: &str, speed: f32, mut hear: impl FnMut(Sound) -> Result<bool>) -> Result<bool> {
        let mut sentences = phonemes::read(text, &self.tts.lang()).ok_or_else(unread)?;
        if sentences.is_empty() {
            sentences.push(Vec::new()); // "* * *" has nothing to say
        }
        for codes in sentences {
            if !hear(self.make(codes, speed)?)? {
                return Ok(false);
            }
        }
        Ok(true)
    }
}

fn unread() -> Error {
    Error::new(500, "the voice could not read this sentence")
}

/// How the words are read, by espeak-ng. It is C and keeps everything in global variables, so only one engine
/// may be here at a time: both functions are called only under the lock of the engine.
mod phonemes {
    use piper_phonemize_sys as c;
    use std::ffi::CString;
    use std::path::Path;

    pub fn open(sounds: &Path) -> bool {
        let Ok(sounds) = CString::new(sounds.to_string_lossy().as_bytes()) else { return false };
        // SAFETY: the string ends with a zero and lives until the function has returned
        unsafe { c::PiperPhonemizeInitialize(sounds.as_ptr()) >= 0 }
    }

    /// The sounds of every sentence that has any.
    pub fn read(text: &str, lang: &str) -> Option<Vec<Vec<i32>>> {
        let text = CString::new(text.replace('\0', " ")).ok()?;
        let lang = CString::new(lang).ok()?;
        // SAFETY: the strings live longer than the call. The answer is copied before it is given back,
        // and its pointers are read only as far as it says itself
        unsafe {
            let answer = c::PiperPhonemizeText(text.as_ptr(), lang.as_ptr());
            if answer.is_null() {
                return None;
            }
            let mut all = Vec::new();
            for sentence in 0..c::PiperPhonemizeResultGetNumSentences(answer) {
                let many = usize::try_from(c::PiperPhonemizeResultGetNumPhonemes(answer, sentence)).unwrap_or(0);
                let codes = c::PiperPhonemizeResultGetPhonemes(answer, sentence);
                if many > 0 && !codes.is_null() {
                    all.push(std::slice::from_raw_parts(codes, many).to_vec());
                }
            }
            c::PiperPhonemizeDestroyResult(answer.cast_mut());
            Some(all)
        }
    }
}

enum Playing {
    Device {
        player: Player,
        _sink: MixerDeviceSink,
    },
    /// The tests listen with a file.
    Until(Instant),
}

#[derive(Default)]
struct Now {
    number: u64,
    playing: Option<Playing>,
}

pub struct Voices {
    dir: PathBuf,
    loads: Loads,
    /// The tests listen with a file.
    heard: Option<PathBuf>,
    now: Mutex<Now>,
    engine: Mutex<Option<Engine>>,
}

/// Takes only the files of a voice out of the archive: `<folder>/<name>.onnx`, its letters, its license and the sounds.
fn unpack(archive: &Path, to: &Path) -> Result<()> {
    fs::create_dir_all(to)?;
    let mut archive = tar::Archive::new(bzip2::read::BzDecoder::new(File::open(archive)?));
    for entry in archive.entries()? {
        let mut entry = entry?;
        if !entry.header().entry_type().is_file() {
            continue;
        }
        let path: PathBuf = entry.path()?.components().skip(1).collect();
        if !path.components().all(|part| matches!(part, Component::Normal(_))) {
            continue;
        }
        let whole = if path.starts_with(SOUNDS) {
            path
        } else if path.components().count() == 1 && path.extension().is_some_and(|end| end == "onnx") {
            "model.onnx".into()
        } else if path == Path::new("tokens.txt") || path == Path::new("MODEL_CARD") {
            path
        } else {
            continue;
        };
        let place = to.join(whole);
        if let Some(folder) = place.parent() {
            fs::create_dir_all(folder)?;
        }
        std::io::copy(&mut entry, &mut File::create(place)?)?;
    }
    Ok(())
}

impl Voices {
    pub fn new(dir: PathBuf) -> Self {
        Voices {
            loads: Loads::new(&dir, HOME, &SITES, "MAQROS_TEST_VOICES"),
            dir,
            heard: std::env::var_os("MAQROS_TEST_SOUND").map(PathBuf::from),
            now: Mutex::default(),
            engine: Mutex::default(),
        }
    }

    fn has(&self, id: &str) -> bool {
        self.dir.join(id).join("model.onnx").is_file()
    }

    pub fn list(&self) -> Vec<VoiceInfo> {
        let info = |kind: &Kind| VoiceInfo {
            id: kind.id,
            lang: kind.lang,
            name: kind.name,
            license: kind.license,
            bytes: kind.file.bytes,
            has: self.has(kind.id),
            got: self.loads.got(kind.id),
        };
        KINDS.iter().map(info).collect()
    }

    /// false = the reader changed their mind.
    pub fn download(&self, id: &str) -> Result<bool> {
        let kind = kind(id)?;
        if self.has(id) {
            return Ok(true);
        }
        self.loads.run(kind.id, |number| {
            let (part, new) = (self.dir.join(format!("{number}.part")), self.dir.join(format!("{number}.new")));
            let done = self.loads.fetch(&kind.file, number, &part).and_then(|whole| {
                if !whole {
                    return Ok(false);
                }
                unpack(&part, &new)?;
                self.settle(kind, number, &new)
            });
            drop(fs::remove_file(&part));
            drop(fs::remove_dir_all(&new)); // only what was not needed is left there
            done
        })
    }

    pub fn cancel(&self) {
        self.loads.cancel();
    }

    fn settle(&self, kind: &Kind, number: u64, new: &Path) -> Result<bool> {
        let _engine = lock(&self.engine); // nobody deletes a voice at the same moment
        if !self.loads.step(number, 0) {
            return Ok(false);
        }
        let sounds = new.join(SOUNDS);
        if !self.dir.join(SOUNDS).exists() {
            fs::rename(&sounds, self.dir.join(SOUNDS))?;
        } else if sounds.exists() {
            fs::remove_dir_all(&sounds)?;
        }
        let place = self.dir.join(kind.id);
        if place.exists() {
            fs::remove_dir_all(&place)?; // without its model
        }
        fs::rename(new, place)?;
        Ok(true)
    }

    pub fn delete(&self, id: &str) -> Result<()> {
        let kind = kind(id)?;
        self.stop();
        let mut engine = lock(&self.engine);
        if engine.as_ref().is_some_and(|engine| engine.id == kind.id) {
            *engine = None;
        }
        let place = self.dir.join(kind.id);
        if place.exists() {
            fs::remove_dir_all(place)?;
        }
        if !KINDS.iter().any(|kind| self.has(kind.id)) {
            *engine = None;
            drop(fs::remove_dir_all(self.dir.join(SOUNDS)));
        }
        Ok(())
    }

    /// The number of the sentence that may speak now.
    fn stop(&self) -> u64 {
        let mut now = lock(&self.now);
        now.playing = None;
        now.number += 1;
        now.number
    }

    /// A voice needs up to 300 MB, so after two quiet minutes it leaves the memory.
    pub fn hush(self: &Arc<Self>) {
        let number = self.stop();
        let voices = Arc::clone(self);
        if !self.loads.is_busy() && self.engine.try_lock().is_ok_and(|engine| engine.is_none()) {
            return;
        }
        thread::spawn(move || {
            thread::sleep(REST_AFTER);
            if lock(&voices.now).number == number {
                *lock(&voices.engine) = None;
            }
        });
    }

    fn is_now(&self, number: u64) -> bool {
        lock(&self.now).number == number
    }

    /// Waits for the end of the sentence. false = it was stopped before the end.
    /// `next` is prepared while this one sounds, so there is no silence between them.
    pub fn say(&self, id: &str, text: &str, rate: f64, next: Option<&str>) -> Result<bool> {
        let kind = kind(id)?;
        #[allow(clippy::cast_possible_truncation)] // a small number
        let speed = rate.clamp(0.5, 3.0) as f32;
        let number = self.stop();
        {
            let mut engine = lock(&self.engine);
            if !self.is_now(number) {
                return Ok(false);
            }
            if !self.has(id) {
                return Err(Error::new(404, "there is no such voice"));
            }
            if engine.as_ref().is_none_or(|engine| engine.id != kind.id) {
                *engine = None; // two voices don't have to fit in the memory
                *engine = Some(Engine::open(&self.dir, kind.id)?);
            }
            let Some(engine) = engine.as_mut() else { return Ok(false) };
            let mut words = text; // the tests write them down once
            let mut play = |sound| self.play(number, kind, std::mem::take(&mut words), sound);
            match engine.ready.take() {
                Some((ready, at, sounds)) if ready == text && at.to_bits() == speed.to_bits() => {
                    for sound in sounds {
                        if !play(sound)? {
                            return Ok(false);
                        }
                    }
                }
                _ => {
                    if !engine.read(text, speed, play)? {
                        return Ok(false);
                    }
                }
            }
            if let Some(next) = next
                && self.is_now(number)
            {
                // its mistake will be told when its turn comes
                let mut sounds = Vec::new();
                let made = engine.read(next, speed, |sound| {
                    sounds.push(sound);
                    Ok(self.is_now(number))
                });
                engine.ready = made.is_ok_and(|whole| whole).then(|| (next.to_string(), speed, sounds));
            }
        }
        loop {
            let mut now = lock(&self.now);
            if now.number != number {
                return Ok(false);
            }
            let ended = match &now.playing {
                Some(Playing::Device { player, .. }) => player.empty(),
                Some(Playing::Until(end)) => Instant::now() >= *end,
                None => true,
            };
            if ended {
                now.playing = None;
                return Ok(true);
            }
            drop(now);
            thread::sleep(LOOK_EVERY);
        }
    }

    fn play(&self, number: u64, kind: &Kind, text: &str, sound: Sound) -> Result<bool> {
        let mut now = lock(&self.now);
        if now.number != number {
            return Ok(false);
        }
        if let Some(heard) = &self.heard {
            let long = Duration::from_secs_f64(sound.samples.len() as f64 / f64::from(sound.rate));
            let loud = sound.samples.iter().fold(0.0_f32, |most, one| most.max(one.abs()));
            let mut file = File::options().create(true).append(true).open(heard)?;
            writeln!(file, "{}|{:.2}|{loud:.2}|{text}", kind.id, long.as_secs_f64())?;
            let from = match now.playing {
                Some(Playing::Until(end)) => end.max(Instant::now()),
                _ => Instant::now(),
            };
            now.playing = Some(Playing::Until(from + long));
            return Ok(true);
        }
        let silent = || Error::new(500, "the speakers of this computer do not answer");
        let rate = NonZero::new(sound.rate).ok_or_else(silent)?;
        let samples = SamplesBuffer::new(NonZero::<u16>::MIN, rate, sound.samples);
        if let Some(Playing::Device { player, .. }) = &now.playing {
            player.append(samples);
            return Ok(true);
        }
        let mut sink = DeviceSinkBuilder::open_default_sink().map_err(|_| silent())?;
        sink.log_on_drop(false);
        let player = Player::connect_new(sink.mixer());
        player.append(samples);
        now.playing = Some(Playing::Device { player, _sink: sink });
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use super::{KINDS, Voices, unpack};
    use std::fs::{self, File};
    use std::path::PathBuf;

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("maqros-voices-{}-{name}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn only_the_files_of_a_voice_leave_the_archive() {
        let dir = folder("unpack");
        let archive = dir.join("a.tar.bz2");
        let mut tar = tar::Builder::new(bzip2::write::BzEncoder::new(
            File::create(&archive).unwrap(),
            bzip2::Compression::fast(),
        ));
        for name in ["v/kk.onnx", "v/tokens.txt", "v/espeak-ng-data/lang/kk", "v/run.sh", "v/more/kk.onnx", "v/xx/evil"]
        {
            let mut header = tar::Header::new_gnu();
            header.set_size(2);
            // the library itself doesn't write such a name
            let name = name.replace("xx", "..");
            header.as_mut_bytes()[..name.len()].copy_from_slice(name.as_bytes());
            header.set_cksum();
            tar.append(&header, &b"ok"[..]).unwrap();
        }
        tar.into_inner().unwrap().finish().unwrap();
        let to = dir.join("to");
        unpack(&archive, &to).unwrap();
        for name in ["model.onnx", "tokens.txt", "espeak-ng-data/lang/kk"] {
            assert!(to.join(name).is_file(), "{name}");
        }
        assert_eq!(fs::read_dir(&to).unwrap().count(), 3);
        assert!(!dir.join("evil").exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn what_a_broken_download_left_is_cleaned() {
        let dir = folder("clean");
        fs::write(dir.join("1.part"), "x").unwrap();
        fs::create_dir_all(dir.join("1.new")).unwrap();
        fs::create_dir_all(dir.join("raya")).unwrap();
        let voices = Voices::new(dir.clone());
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        assert!(voices.list().iter().all(|voice| !voice.has && voice.got.is_none()));
        assert!(voices.say("raya", "text", 1.0, None).is_err());
        assert!(voices.say("../raya", "text", 1.0, None).is_err());
        assert!(voices.delete("..").is_err());
        fs::write(dir.join("raya/model.onnx"), "x").unwrap();
        voices.delete("raya").unwrap();
        assert!(!dir.join("raya").exists());
        assert!(KINDS.iter().all(|kind| kind.file.sha256.len() == 64));
        fs::remove_dir_all(dir).unwrap();
    }
}
