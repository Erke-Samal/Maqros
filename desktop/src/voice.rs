// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// reading aloud. the window of Linux has no voice of its own, so the programs of the system speak: they are not
// a part of Maqros and need no internet. Windows and the browsers speak by themselves, Android has SystemPlugin.kt
use maqros_core::{Error, Result};
use std::io::ErrorKind;
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::Duration;

const LOOK_EVERY: Duration = Duration::from_millis(20);

/// One sentence at a time, a new one stops the old one.
#[derive(Default)]
pub struct Voice(Mutex<Now>);

#[derive(Default)]
struct Now {
    number: u64,
    speaks: Option<Child>,
    through_service: bool, // it goes on speaking when spd-say is closed
}

impl Now {
    fn stop(&mut self) {
        let Some(mut child) = self.speaks.take() else { return };
        drop(child.kill());
        drop(child.wait());
        if self.through_service {
            drop(program("spd-say").arg("--cancel").status());
        }
    }
}

impl Voice {
    fn lock(&self) -> MutexGuard<'_, Now> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn hush(&self) {
        self.lock().stop();
    }

    /// Waits for the end of the sentence. false = it was stopped before the end.
    pub fn say(&self, text: &str, lang: &str, rate: f64) -> Result<bool> {
        let rate = rate.clamp(0.5, 3.0);
        // the voices that the reader has chosen for the whole system come first
        let mut service = program("spd-say");
        service.args(["--wait", "--language", lang, "--rate", &service_rate(rate).to_string(), "--", text]);
        let mut espeak = program("espeak-ng");
        espeak.args(["-v", lang, "-s", &format!("{:.0}", 170.0 * rate), "--", text]);

        let mut found = false;
        for (mut command, through_service) in [(service, true), (espeak, false)] {
            match self.run(&mut command, through_service) {
                Ok(Some(true)) => return Ok(true),
                Ok(None) => return Ok(false),
                Ok(Some(false)) => found = true, // no such voice, or the service does not work
                Err(error) if error.kind() == ErrorKind::NotFound => {}
                Err(error) => return Err(error.into()),
            }
        }
        Err(if found {
            Error::new(400, "this language has no voice on this computer, look for one in the settings")
        } else {
            Error::new(
                404,
                "there is no voice on this computer: download one in the settings, or install speech-dispatcher or espeak-ng",
            )
        })
    }

    /// Some(did it work), None = stopped.
    fn run(&self, command: &mut Command, through_service: bool) -> std::io::Result<Option<bool>> {
        let number = {
            let mut now = self.lock();
            now.stop();
            now.speaks = Some(command.spawn()?);
            now.through_service = through_service;
            now.number += 1;
            now.number
        };
        loop {
            thread::sleep(LOOK_EVERY);
            let mut now = self.lock();
            if now.number != number {
                return Ok(None);
            }
            let Some(child) = &mut now.speaks else { return Ok(None) };
            if let Some(status) = child.try_wait()? {
                now.speaks = None;
                return Ok(Some(status.success()));
            }
        }
    }
}

/// -100..100, 0 is the usual speed.
fn service_rate(rate: f64) -> i32 {
    #[allow(clippy::cast_possible_truncation)] // between -50 and 100
    let steps = if rate < 1.0 { (rate - 1.0) * 100.0 } else { (rate - 1.0) * 50.0 } as i32;
    steps
}

fn program(name: &str) -> Command {
    let mut command = Command::new(name);
    command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    // an AppImage has its own libraries, a program of the system needs those of the system
    if std::env::var_os("APPIMAGE").is_some() {
        command.env_remove("LD_LIBRARY_PATH");
    }
    command
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_speed_stays_in_the_borders_of_the_service() {
        assert_eq!([0.5, 1.0, 2.0, 3.0].map(service_rate), [-50, 0, 50, 100]);
    }

    #[test]
    fn a_new_sentence_and_hush_stop_the_old_one() {
        let voice = Voice::default();
        thread::scope(|scope| {
            let long = scope.spawn(|| voice.run(Command::new("sleep").arg("20"), false).unwrap());
            while voice.lock().speaks.is_none() {
                thread::sleep(LOOK_EVERY);
            }
            assert_eq!(voice.run(&mut Command::new("true"), false).unwrap(), Some(true));
            assert_eq!(long.join().unwrap(), None);
            let long = scope.spawn(|| voice.run(Command::new("sleep").arg("20"), false).unwrap());
            while voice.lock().speaks.is_none() {
                thread::sleep(LOOK_EVERY);
            }
            voice.hush();
            assert_eq!(long.join().unwrap(), None);
        });
        assert_eq!(voice.run(&mut Command::new("false"), false).unwrap(), Some(false));
    }
}
