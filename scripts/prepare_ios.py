"""Use the desktop king icon and leave the iOS build unsigned.

GitHub has no Apple signing certificate. Sideloadly or AltStore signs the
IPA with the person's own Apple ID when they install it.
"""

from pathlib import Path
import json

ROOT = Path(__file__).resolve().parents[1]
APP_ICON = ROOT / "ios" / "App" / "App" / "Assets.xcassets" / "AppIcon.appiconset"
PODFILE = ROOT / "ios" / "App" / "Podfile"
PROJECT = ROOT / "ios" / "App" / "App.xcodeproj" / "project.pbxproj"

SIGNING_OFF = """\
\t\t\t\tCODE_SIGNING_ALLOWED = NO;
\t\t\t\tCODE_SIGNING_REQUIRED = NO;
\t\t\t\tCODE_SIGN_IDENTITY = "";
"""

POD_SIGNING = """\
  installer.pods_project.targets.each do |target|
    target.build_configurations.each do |config|
      config.build_settings["CODE_SIGNING_ALLOWED"] = "NO"
      config.build_settings["CODE_SIGNING_REQUIRED"] = "NO"
      config.build_settings["CODE_SIGN_IDENTITY"] = ""
    end
  end
"""


def main() -> None:
    if not APP_ICON.is_dir() or not (APP_ICON / "AppIcon-1024.png").is_file():
        raise SystemExit("The iOS icon is not ready.")
    if not PODFILE.is_file() or not PROJECT.is_file():
        raise SystemExit("The iOS project is not here yet.")
    (APP_ICON / "Contents.json").write_text(
        json.dumps(
            {
                "images": [
                    {
                        "filename": "AppIcon-1024.png",
                        "idiom": "universal",
                        "platform": "ios",
                        "size": "1024x1024",
                    }
                ],
                "info": {"author": "xcode", "version": 1},
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    project = PROJECT.read_text(encoding="utf-8")
    if "CODE_SIGNING_ALLOWED = NO" not in project:
        project = project.replace("buildSettings = {", "buildSettings = {\n" + SIGNING_OFF)
        PROJECT.write_text(project, encoding="utf-8")
    podfile = PODFILE.read_text(encoding="utf-8")
    needle = "assertDeploymentTarget(installer)"
    if "CODE_SIGNING_ALLOWED" not in podfile:
        if needle not in podfile:
            raise SystemExit("The iOS Podfile has no post_install block yet.")
        PODFILE.write_text(podfile.replace(needle, needle + "\n" + POD_SIGNING, 1), encoding="utf-8")


if __name__ == "__main__":
    main()
