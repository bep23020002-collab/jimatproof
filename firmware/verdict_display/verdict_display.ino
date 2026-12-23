// JimatProof verdict display: "Real saving, or luck?" on an ESP32 with a 128x64 I2C OLED.
// Built for GenHacks (Dec 2026). It is new and separate from the GridGuard meter firmware, needs only
// USB power, and never touches mains wiring.
//
//   Short press BOOT     show the answer, then the next round
//   Hold BOOT 3 seconds  switch the screen driver (SH1106 <-> SSD1306). The choice is remembered.
//                        Do this if the picture is shifted, noisy or blank.
// The driver is first guessed from the screen's status byte, so most panels work straight away.
//
// The rounds are built in (rounds.h), so it works with no network. Wi-Fi is optional: copy
// secrets.example.h to secrets.h and the rounds then come from the JimatProof site (/data/rounds).
//
// Boards and wiring (OLED VCC -> 3V3, GND -> GND):
//   ESP32 DevKit / ESP32 Dev Module   SDA -> GPIO 21, SCL -> GPIO 22, BOOT is GPIO 0
//       arduino-cli compile --fqbn esp32:esp32:esp32
//   ESP32-C3 SuperMini / C3 Dev Module SDA -> GPIO 6,  SCL -> GPIO 7,  BOOT is GPIO 9
//       arduino-cli compile --fqbn esp32:esp32:esp32c3:CDCOnBoot=cdc
//   (On the C3, GPIO 8 and 9 are the board's default I2C pins, but 9 is the BOOT button, so 6 and 7 are used.)
// Libraries: Adafruit GFX, Adafruit SH110X, Adafruit SSD1306 (ArduinoJson only with Wi-Fi).

#include <Adafruit_GFX.h>
#include <Adafruit_SH110X.h>
#include <Adafruit_SSD1306.h>
#include <Preferences.h>
#include <Wire.h>
#if __has_include("secrets.h")
#include "secrets.h"  // WIFI_SSID, WIFI_PASS, ROUNDS_URL
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#define HAVE_WIFI 1
#else
#define HAVE_WIFI 0
#endif

#if CONFIG_IDF_TARGET_ESP32C3
constexpr int PIN_SDA = 6, PIN_SCL = 7, PIN_BUTTON = 9;
constexpr bool DEFAULT_SH1106 = false;  // 0.96" panels, the usual partner of a C3 SuperMini, are SSD1306
constexpr char BOARD[] = "ESP32-C3";
#elif CONFIG_IDF_TARGET_ESP32
constexpr int PIN_SDA = 21, PIN_SCL = 22, PIN_BUTTON = 0;
constexpr bool DEFAULT_SH1106 = true;  // 1.3" panels are usually SH1106
constexpr char BOARD[] = "ESP32";
#else
#error "Set PIN_SDA, PIN_SCL and PIN_BUTTON for this board (only ESP32 and ESP32-C3 are set up)."
#endif
constexpr uint32_t HOLD_MS = 3000;  // hold BOOT this long to switch the screen driver

Adafruit_SH1106G sh(128, 64, &Wire, -1);
Adafruit_SSD1306 ssd(128, 64, &Wire, -1);
Preferences prefs;
bool isSh1106 = DEFAULT_SH1106;
enum : uint8_t { DRIVER_AUTO = 0, DRIVER_SH1106 = 1, DRIVER_SSD1306 = 2 };  // what is saved after a long hold
uint8_t oledAddr = 0;  // 0x3C or 0x3D, found at start; 0 = no screen answered

struct Round {
  int days;   // days on each side
  int total;  // total electricity, percent less
  bool real;  // true: code cut the power by 20%
  int use;    // power in each use, percent change
  int luck;   // luck alone looks this good, percent of the time; -1: not enough days to say
};
#include "rounds.h"  // built in: made from data/earlier-readings-summary.json by make-rounds.mjs

constexpr int MAX_ROUNDS = 8;
Round rounds[MAX_ROUNDS];
int roundCount = 0, current = 0;
bool answered = false;

Adafruit_GFX& oled() { return isSh1106 ? static_cast<Adafruit_GFX&>(sh) : static_cast<Adafruit_GFX&>(ssd); }
void clearScreen() { isSh1106 ? sh.clearDisplay() : ssd.clearDisplay(); }
void show() { isSh1106 ? sh.display() : ssd.display(); }

void centered(const String& text, int y, int size) {
  oled().setTextSize(size);
  oled().setCursor(max(0, (128 - static_cast<int>(text.length()) * 6 * size) / 2), y);
  oled().print(text);
}

uint8_t findScreen() {
  for (uint8_t addr : {0x3C, 0x3D}) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) return addr;
  }
  return 0;
}

// Which chip drives the panel? Most SH1106 panels answer a status read with xxxx1000 and most SSD1306 panels
// with xxxx0011 or xxxx0110 (the same test the ss_oled library uses). 1: SH1106, 0: SSD1306, -1: cannot tell.
int guessDriver() {
  Wire.beginTransmission(oledAddr);
  Wire.write(0x00);
  if (Wire.endTransmission(false) != 0) return -1;
  if (Wire.requestFrom(oledAddr, static_cast<size_t>(1)) != 1) return -1;
  const uint8_t status = Wire.read() & 0x0F;
  return status == 0x08 ? 1 : (status == 0x03 || status == 0x06) ? 0 : -1;
}

// Start the chosen driver. Wire is already running on our pins, so neither library may restart it.
bool startScreen() {
  const bool ok = isSh1106 ? sh.begin(oledAddr, false) : ssd.begin(SSD1306_SWITCHCAPVCC, oledAddr, false, false);
  if (!ok) return false;
  oled().setTextColor(1);
  oled().setTextWrap(false);
  return true;
}

String span(int days) { return days == 1 ? "day" : days == 7 ? "week" : String(days) + " days"; }

void drawSplash() {
  clearScreen();
  centered("JimatProof", 4, 2);
  centered("real saving, or luck?", 28, 1);
  centered(String("screen: ") + (isSh1106 ? "SH1106" : "SSD1306"), 44, 1);
  centered("hold BOOT 3s: other", 55, 1);
  show();
}

void drawQuestion(const Round& r) {
  clearScreen();
  centered(String(current + 1) + "/" + String(roundCount) + " vs " + span(r.days) + " before", 0, 1);
  centered(String(r.total) + "%", 13, 3);
  centered("less electricity", 40, 1);
  centered("REAL, OR LUCK? [BOOT]", 55, 1);
  show();
}

void drawAnswer(const Round& r) {
  clearScreen();
  centered(r.real ? "REAL" : "LUCK", 2, 3);
  if (r.days < 7) {  // the same one-week rule as the site
    centered("JimatProof: too early", 32, 1);
    centered("needs a week a side", 43, 1);
  } else {
    centered("power per use " + String(r.use > 0 ? "+" : "") + String(r.use) + "%", 32, 1);
    centered(r.luck <= 1 ? String("luck does that <1%") : "luck does that " + String(r.luck) + "%", 43, 1);
  }
  centered("[BOOT] next", 56, 1);
  show();
}

void drawCurrent() { answered ? drawAnswer(rounds[current]) : drawQuestion(rounds[current]); }

void switchDriver() {
  isSh1106 = !isSh1106;
  prefs.putUChar("driver", isSh1106 ? DRIVER_SH1106 : DRIVER_SSD1306);
  Serial.printf("Screen driver is now %s (saved).\n", isSh1106 ? "SH1106" : "SSD1306");
  if (!oledAddr || !startScreen()) return;
  drawSplash();
  delay(1200);
  drawCurrent();
}

#if HAVE_WIFI
bool fetchRounds() {
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  for (uint32_t t = millis(); WiFi.status() != WL_CONNECTED;) {
    if (millis() - t > 12000) return false;
    delay(200);
  }
  WiFiClientSecure client;
  client.setInsecure();  // public, read-only percentages: nothing secret is sent or received
  HTTPClient http;
  http.setTimeout(8000);
  if (!http.begin(client, ROUNDS_URL)) return false;
  const int code = http.GET();
  JsonDocument doc;
  const bool ok = code == 200 && !deserializeJson(doc, http.getString());
  http.end();
  if (!ok) return false;
  Round fresh[MAX_ROUNDS];
  int n = 0;
  for (JsonObject o : doc["rounds"].as<JsonArray>()) {
    if (n == MAX_ROUNDS) break;
    fresh[n++] = {o["days"] | 0, o["total"] | 0, o["real"] | false, o["use"] | 0, o["luck"].isNull() ? -1 : o["luck"].as<int>()};
  }
  if (n == 0) return false;  // keep the built-in rounds
  for (int i = 0; i < n; i++) rounds[i] = fresh[i];
  roundCount = n;
  return true;
}
#endif

void setup() {
  Serial.begin(115200);
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  prefs.begin("jimatproof", false);
  for (const Round& r : BUILT_IN) rounds[roundCount++] = r;

  Wire.begin(PIN_SDA, PIN_SCL);
  Serial.printf("\nJimatProof verdict display on %s. OLED: SDA=GPIO%d SCL=GPIO%d. BOOT=GPIO%d.\n", BOARD, PIN_SDA, PIN_SCL, PIN_BUTTON);
  // No screen yet? Keep looking, so the wiring can be fixed without a reset.
  for (int tries = 0; !(oledAddr = findScreen()); tries++) {
    if (tries % 4 == 0) Serial.printf("No OLED answers on SDA=GPIO%d SCL=GPIO%d. Check VCC, GND and whether SDA and SCL are swapped.\n", PIN_SDA, PIN_SCL);
    delay(500);
  }
  const uint8_t saved = prefs.getUChar("driver", DRIVER_AUTO);
  const int guess = guessDriver();
  const char* why = saved != DRIVER_AUTO ? "saved" : guess >= 0 ? "guessed from the screen's status byte" : "the usual one for this board";
  isSh1106 = saved != DRIVER_AUTO ? saved == DRIVER_SH1106 : guess >= 0 ? guess == 1 : DEFAULT_SH1106;
  Serial.printf("OLED found at 0x%02X. Driver: %s (%s). If the picture looks wrong or stays dark, hold BOOT for 3 seconds.\n", oledAddr, isSh1106 ? "SH1106" : "SSD1306", why);
  if (!startScreen()) Serial.println("The screen driver could not start (out of memory?).");
  drawSplash();
  delay(1800);
#if HAVE_WIFI
  Serial.println(fetchRounds() ? "Rounds from the site." : "No connection: built-in rounds.");
#else
  Serial.println("Built-in rounds.");
#endif
  drawCurrent();
}

void loop() {
  static bool wasDown = false, held = false;
  static uint32_t changed = 0, downAt = 0;
  const bool down = digitalRead(PIN_BUTTON) == LOW;
  const uint32_t now = millis();
  if (down && wasDown && !held && now - downAt >= HOLD_MS) {  // a long hold: switch the driver once
    held = true;
    switchDriver();
    return;
  }
  if (down == wasDown || now - changed < 40) return;  // debounce
  changed = now;
  wasDown = down;
  if (down) {
    downAt = now;
    held = false;
    return;
  }
  if (held) return;  // the release after a long hold does nothing
  answered = !answered;  // a short press, acted on when the button is let go
  if (!answered) current = (current + 1) % roundCount;
  drawCurrent();
}
