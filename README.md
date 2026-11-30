# Local Study for Android

An offline app for preview, the training draw, chapter unlocks, and playing through every chapter. Studies and progress stay on the phone. The progress file is the same one Local Study uses on the computer.

## Install

Open the [phone release](https://github.com/AlbanKrasniqi007/local-study-phone/releases/tag/phone) on the phone and download `LocalStudy.apk`. Android will ask you to allow installation from the browser. The app does not need a connection after that.

This build installs on Android. An iPhone cannot install an app from GitHub.

The Vienna Gambit study is already in the app, with the progress that was saved on the computer. Other studies still come across as files.

## Bring a study from the computer

The computer keeps studies in:

`%LOCALAPPDATA%\LichessLocalStudy\studies`

Each study is a `.pgn` file. The matching progress file has the same name and ends in `.progress.json`. Copy both to the phone.

1. Import the `.pgn`.
2. Open the study and import the `.progress.json`.

Save progress writes a new `.progress.json`. Copy that file back beside the study on the computer and the reps, unlocks, and training settings come with it.

Preview is what adds a perfect run. Ten perfect runs open the next chapter. Every tenth chapter also needs a perfect test of the ten before it. Train draws a random line from the learned lines, the first N lines, or every line. Play and Play all watch the moves, including chapters that are still locked.
