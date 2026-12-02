"""Sign the Android build with one key and a higher version.

A new debug keystore on every GitHub run makes Android refuse the update
and ask for an uninstall, which deletes the study progress.
"""

from pathlib import Path
import base64
import os
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
GRADLE = ROOT / "android" / "app" / "build.gradle"
KEYSTORE = ROOT / "android" / "app" / "local-study.keystore"


def main() -> None:
    password = os.environ.get("LOCAL_STUDY_STORE_PASSWORD", "").strip()
    key_password = os.environ.get("LOCAL_STUDY_KEY_PASSWORD", "").strip()
    encoded = os.environ.get("LOCAL_STUDY_KEYSTORE_B64", "").strip()
    version = os.environ.get("VERSION_CODE", "").strip()
    if not password or not key_password or not encoded or not version.isdigit():
        raise SystemExit("The update signing values are missing.")
    if not GRADLE.is_file():
        raise SystemExit("The Android project is not here yet.")
    KEYSTORE.write_bytes(base64.b64decode(encoded))
    text = GRADLE.read_text(encoding="utf-8")
    text = re.sub(r"versionCode\s+\d+", f"versionCode {version}", text, count=1)
    text = re.sub(r'versionName\s+"[^"]*"', f'versionName "1.{version}"', text, count=1)
    if "signingConfigs.localstudy" not in text:
        text = text.replace(
            "android {\n",
            """android {
    signingConfigs {
        localstudy {
            storeFile file("local-study.keystore")
            storePassword System.getenv("LOCAL_STUDY_STORE_PASSWORD")
            keyAlias "localstudy"
            keyPassword System.getenv("LOCAL_STUDY_KEY_PASSWORD")
        }
    }
""",
            1,
        )
        text = text.replace(
            "buildTypes {\n",
            """buildTypes {
        debug {
            signingConfig signingConfigs.localstudy
        }
""",
            1,
        )
        text = text.replace(
            "release {\n",
            "release {\n            signingConfig signingConfigs.localstudy\n",
            1,
        )
    GRADLE.write_text(text, encoding="utf-8")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        sys.exit(str(error))
