// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
mod common;
use common::*;

fn days_ago(n: i32) -> String {
    let db = rusqlite::Connection::open_in_memory().unwrap();
    db.query_row("SELECT date('now', ?1 || ' days')", [-n], |row| row.get(0)).unwrap()
}

#[test]
fn the_same_day_is_added_up() {
    let (_dir, mut library) = empty();
    let (first, second) = (book(&mut library, "First"), book(&mut library, "Second"));
    library.save_progress(&first.id, "x", 1.0).unwrap(); // the last page alone is not enough
    library.save_progress(&second.id, "x", 1.0).unwrap();
    library.set_finished(&second.id, true).unwrap();
    let today = days_ago(0);
    library.add_time(&first.id, &today, 30).unwrap();
    library.add_time(&first.id, &today, 45).unwrap();
    library.add_time(&second.id, &today, 100).unwrap();

    let stats = library.stats(&today).unwrap();
    assert_eq!((stats.today_seconds, stats.finished, stats.streak), (175, 1, 1));
    assert_eq!(stats.days.len(), 14);
    assert_eq!((&stats.days[0].day, stats.days[0].seconds), (&days_ago(13), 0));
    assert_eq!((&stats.days[13].day, stats.days[13].seconds), (&today, 175));
    let books: Vec<_> = stats.books.iter().map(|book| (book.title.as_str(), book.seconds)).collect();
    assert_eq!(books, [("Second", 100), ("First", 75)]);
    let json = serde_json::to_value(&stats).unwrap();
    assert_eq!(json["todaySeconds"], 175);
}

#[test]
fn wrong_time() {
    let (_dir, mut library) = empty();
    let id = book(&mut library, "First").id;
    let today = days_ago(0);
    for seconds in [0, 121] {
        assert_eq!(fields(library.add_time(&id, &today, seconds)), ["seconds"]);
    }
    for day in [&days_ago(5), &days_ago(-5), "today", "now", "2026-02-31", "", " "] {
        assert_eq!(fields(library.add_time(&id, day, 30)), ["day"], "{day}");
        assert_eq!(fields(library.stats(day)), ["today"], "{day}");
    }
    assert_eq!(status(library.add_time("nothing", &today, 30)), 404);
    library.add_time(&id, &days_ago(1), 30).unwrap(); // after midnight in another time zone
    library.add_time(&id, &days_ago(-1), 30).unwrap();
}

#[test]
fn streak() {
    let (dir, mut library) = empty();
    let books = [book(&mut library, "First").id, book(&mut library, "Second").id];
    let db = sql(&dir);
    let read = |n, book: usize| {
        db.execute("INSERT INTO reading_days VALUES (?1, ?2, 'phone', 60)", [&books[book], &days_ago(n)]).unwrap();
    };
    let streak = || library.stats(&days_ago(0)).unwrap().streak;
    assert_eq!(streak(), 0);
    read(4, 0); // a gap on day 3
    read(2, 0);
    read(1, 0);
    read(1, 1); // two books on one day are still one day
    assert_eq!(streak(), 2); // today is not read yet, still alive
    read(0, 0);
    assert_eq!(streak(), 3);
    read(-1, 0); // a phone where it is already tomorrow
    assert_eq!(streak(), 3);
    db.execute("DELETE FROM reading_days WHERE day >= ?1", [days_ago(1)]).unwrap();
    assert_eq!(streak(), 0);
}

#[test]
fn two_devices_are_added_and_a_deleted_book_keeps_the_day() {
    let (dir, mut library) = empty();
    let id = book(&mut library, "First").id;
    let today = days_ago(0);
    library.add_time(&id, &today, 60).unwrap();
    sql(&dir).execute("INSERT INTO reading_days VALUES (?1, ?2, 'phone', 40)", [&id, &today]).unwrap();
    assert_eq!(library.stats(&today).unwrap().books[0].seconds, 100);
    library.delete_book(&id).unwrap();
    let stats = library.stats(&today).unwrap();
    assert!(stats.books.is_empty());
    assert_eq!((stats.today_seconds, stats.streak), (100, 1));
}

#[test]
fn listening_is_counted_beside_reading() {
    let (_dir, mut library) = empty();
    let (heard, read) = (audiobook(&mut library, "Heard", 1), book(&mut library, "Read"));
    let (today, yesterday) = (days_ago(0), days_ago(1));
    library.add_listening(&heard.id, &today, 60).unwrap();
    let stats = library.stats(&today).unwrap();
    assert_eq!((stats.today_listened, stats.today_seconds, stats.streak), (60, 0, 1));
    let day = stats.days.last().unwrap();
    assert_eq!((day.seconds, day.listened), (0, 60));
    assert_eq!((stats.books[0].seconds, stats.books[0].listened), (0, 60));

    library.add_listening(&heard.id, &today, 40).unwrap();
    library.add_time(&read.id, &yesterday, 30).unwrap();
    let stats = library.stats(&today).unwrap();
    assert_eq!((stats.today_listened, stats.today_seconds, stats.streak), (100, 0, 2));
    let books: Vec<_> = stats.books.iter().map(|b| (b.title.as_str(), b.seconds, b.listened)).collect();
    assert_eq!(books, [("Heard", 0, 100), ("Read", 30, 0)]);
    assert_eq!(serde_json::to_value(&stats).unwrap()["todayListened"], 100);

    assert_eq!(fields(library.add_listening(&heard.id, &today, 121)), ["seconds"]);
    assert_eq!(fields(library.add_listening(&heard.id, "today", 10)), ["day"]);
    assert_eq!(status(library.add_listening("nothing", &today, 10)), 404);
}
