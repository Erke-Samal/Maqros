// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
mod common;
use common::{book, empty, sql, status};
use maqros_core::Stroke;

fn stroke(number: u8, page: u32) -> Stroke {
    let id = format!("00000000-0000-4000-8000-0000000000{number:02}");
    Stroke { id, page, color: "red".into(), width: 30, points: "10 20 300 400".into() }
}

#[test]
fn strokes_are_kept_until_they_are_rubbed_out() {
    let (dir, mut library) = empty();
    let (one, other) = (book(&mut library, "Physics"), book(&mut library, "Art"));
    let (first, second) = (stroke(1, 0), stroke(2, 7));
    library.add_stroke(&one.id, &first).unwrap();
    library.add_stroke(&one.id, &second).unwrap();
    assert_eq!(library.ink(&one.id).unwrap(), [first.clone(), second.clone()]);
    assert!(library.ink(&other.id).unwrap().is_empty());

    library.delete_stroke(&first.id).unwrap();
    library.delete_stroke(&first.id).unwrap();
    assert_eq!(library.ink(&one.id).unwrap(), [second]);
    let points: String =
        sql(&dir).query_row("SELECT points FROM ink WHERE id = ?1", [&first.id], |row| row.get(0)).unwrap();
    assert_eq!(points, "", "a deleted line takes no place");

    library.delete_book(&one.id).unwrap();
    assert!(library.ink(&one.id).unwrap().is_empty());
}

#[test]
fn only_a_real_stroke_is_taken() {
    let (_dir, mut library) = empty();
    let book = book(&mut library, "Physics");
    let good = stroke(1, 0);
    for points in ["", "1", "1 2 3", "1 -2", "1  2", "1 2;", "1.5 2"] {
        let bad = Stroke { points: points.into(), ..good.clone() };
        assert_eq!(status(library.add_stroke(&book.id, &bad)), 400, "{points}");
    }
    assert_eq!(status(library.add_stroke(&book.id, &Stroke { color: "pink\"".into(), ..good.clone() })), 400);
    assert_eq!(status(library.add_stroke(&book.id, &Stroke { width: 0, ..good.clone() })), 400);
    assert_eq!(status(library.add_stroke(&book.id, &Stroke { id: "x".into(), ..good.clone() })), 400);
    assert_eq!(status(library.add_stroke("nothing", &good)), 404);
    for color in ["#12345", "#12345g", "marker#", "#1234567", "pen#123456"] {
        assert_eq!(
            status(library.add_stroke(&book.id, &Stroke { color: color.into(), ..good.clone() })),
            400,
            "{color}"
        );
    }
    library.add_stroke(&book.id, &good).unwrap();
    library.add_stroke(&book.id, &Stroke { color: "#1e90ff".into(), ..stroke(2, 0) }).unwrap();
    library.add_stroke(&book.id, &Stroke { color: "marker#1e90ff".into(), ..stroke(3, 0) }).unwrap();
}
