# Verdict display

"Real saving, or luck?" on an ESP32 and a 128×64 I2C OLED, made during GenHacks (Dec 2026). It shows the same five
rounds as the class game on the site's details page: a drop in total electricity, then what really happened and what JimatProof says.
It runs from USB power, needs no network, and is separate from the GridGuard meter (it never touches mains wiring).

| | ESP32 DevKit (ESP32 Dev Module) | ESP32-C3 SuperMini |
|---|---|---|
| OLED SDA | GPIO 21 | GPIO 6 |
| OLED SCL | GPIO 22 | GPIO 7 |
| Button | BOOT (GPIO 0) | BOOT (GPIO 9) |
| Build | `arduino-cli compile --fqbn esp32:esp32:esp32 firmware/verdict_display` | `arduino-cli compile --fqbn esp32:esp32:esp32c3:CDCOnBoot=cdc firmware/verdict_display` |

OLED VCC goes to 3V3 and GND to GND. Libraries: Adafruit GFX, Adafruit SH110X, Adafruit SSD1306.

- **Short press BOOT:** show the answer, then the next round.
- **Hold BOOT for 3 seconds:** switch between the SH1106 and SSD1306 drivers. The choice is saved. Do this if the
  picture is shifted, noisy or dark: the two chips look the same from outside. (The firmware first guesses the chip
  from its status byte, so most panels need no switching.)
- The screen is found at 0x3C or 0x3D. If none answers, the serial port (115200) says so and it keeps looking, so the
  wiring can be fixed without a reset.

The rounds in `rounds.h` are made from the same data as the website (`node firmware/verdict_display/make-rounds.mjs`).
Optional: copy `secrets.example.h` to `secrets.h` and the rounds are fetched from the site's `/data/rounds` instead.

Status on 23 Dec 2026: compiles for both boards, with and without Wi-Fi. Not yet run on a board.
