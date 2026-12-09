# Local Study

An offline app for preview, the training draw, chapter unlocks, and playing through every chapter. Studies and progress stay on the phone. The progress file is the same one Local Study uses on the computer.

## Install

Open the [phone release](https://github.com/AlbanKrasniqi007/local-study-phone/releases/tag/phone).

Android: download `LocalStudy.apk` and open it. Android asks you to allow installation from the browser. The app needs no connection after that, and a later download updates it in place.

iPhone: download `LocalStudy.ipa` and install it with [Sideloadly](https://sideloadly.io) or [AltStore](https://altstore.io), using an Apple ID. Safari leaves an IPA unopened. A free Apple ID install lasts 7 days, then Sideloadly or AltStore can refresh it.

A new install starts empty until a study is imported.

## Bring a study from the computer

The computer keeps studies in:

`%LOCALAPPDATA%\LichessLocalStudy\studies`

Each study is a `.pgn` file. The matching progress file has the same name and ends in `.progress.json`. Copy both to the phone.

1. Import the `.pgn`.
2. Open the study and import the `.progress.json`.

Save progress writes a new `.progress.json`. Copy that file back beside the study on the computer and the reps, unlocks, and training settings come with it.

Preview is what adds a perfect run. Ten perfect runs open the next chapter. Every tenth chapter also needs a perfect test of the ten before it. Train draws a random line from the learned lines, the first N lines, or every line. Play and Play all watch the moves, including chapters that are still locked.
