"""Put the desktop king icon on the Android launcher."""

from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "icon"
RES = ROOT / "android" / "app" / "src" / "main" / "res"

def main() -> None:
    if not RES.is_dir():
        raise SystemExit("The Android project is not here yet.")
    for icon in SOURCE.rglob("*.png"):
        target = RES / icon.relative_to(SOURCE)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(icon, target)
    color = RES / "values" / "ic_launcher_background.xml"
    color.write_text(
        """<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#133920</color>
</resources>
""",
        encoding="utf-8",
    )

if __name__ == "__main__":
    main()
