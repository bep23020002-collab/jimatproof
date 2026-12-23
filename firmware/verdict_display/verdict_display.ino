// JimatProof verdict display: "Real saving, or luck?" on an ESP32 with a 128x64 OLED.
// Built for GenHacks (Dec 2026). It is new and separate from the GridGuard meter firmware, needs only
// USB power, and never touches mains wiring.
//
//   Press BOOT        show the answer, then the next round
//   Wi-Fi (optional)  copy secrets.example.h to secrets.h; the rounds then come from the JimatProof site
//                     (/data/rounds). Without it, the rounds built in below are used.
//
// Wiring: OLED VCC -> 3V3, GND -> GND, SDA -> GPIO 21, SCL -> GPIO 22 (change the two pins below if yours differ).
// Board: ESP32 Dev Module. Libraries: Adafruit GFX, Adafruit SH110X, Adafruit SSD1306, ArduinoJson.

#include <Adafruit_GFX.h>
#include <Adafruit_SH110X.h>
#include <Adafruit_SSD1306.h>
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

constexpr int PIN_SDA = 21, PIN_SCL = 22, PIN_BUTTON = 0;  // GPIO 0 is the BOOT button on most ESP32 boards
constexpr uint8_t OLED_ADDR = 0x3C;
#ifndef OLED_IS_SH1106
#define OLED_IS_SH1106 1  // 1.3" panels are usually SH1106; set 0 for a 0.96" SSD1306
#endif

Adafruit_SH1106G sh(128, 64, &Wire, -1);
Adafruit_SSD1306 ssd(128, 64, &Wire, -1);
Adafruit_GFX& oled = OLED_IS_SH1106 ? static_cast<Adafruit_GFX&>(sh) : static_cast<Adafruit_GFX&>(ssd);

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

void clearScreen() { OLED_IS_SH1106 ? sh.clearDisplay() : ssd.clearDisplay(); }
void show() { OLED_IS_SH1106 ? sh.display() : ssd.display(); }

void centered(const String& text, int y, int size) {
  oled.setTextSize(size);
  oled.setCursor(max(0, (128 - static_cast<int>(text.length()) * 6 * size) / 2), y);
  oled.print(text);
}

String span(int days) { return days == 1 ? "day" : days == 7 ? "week" : String(days) + " days"; }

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
    centered("too early to tell:", 32, 1);
    centered("wait a week each side", 43, 1);
  } else {
    centered("power per use " + String(r.use > 0 ? "+" : "") + String(r.use) + "%", 32, 1);
    centered(r.luck <= 1 ? String("luck does that <1%") : "luck does that " + String(r.luck) + "%", 43, 1);
  }
  centered("JimatProof", 56, 1);
  show();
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
  int n = 0;
  for (JsonObject o : doc["rounds"].as<JsonArray>()) {
    if (n == MAX_ROUNDS) break;
    rounds[n++] = {o["days"] | 0, o["total"] | 0, o["real"] | false, o["use"] | 0, o["luck"].isNull() ? -1 : o["luck"].as<int>()};
  }
  if (n == 0) return false;
  roundCount = n;
  return true;
}
#endif

void setup() {
  Serial.begin(115200);
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  Wire.begin(PIN_SDA, PIN_SCL);
  if (OLED_IS_SH1106) sh.begin(OLED_ADDR, true);
  else ssd.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR);
  oled.setTextColor(1);
  oled.setTextWrap(false);
  clearScreen();
  centered("JimatProof", 8, 2);
  centered("real saving, or luck?", 38, 1);
  show();
  delay(1500);
  for (const Round& r : BUILT_IN) rounds[roundCount++] = r;
#if HAVE_WIFI
  Serial.println(fetchRounds() ? "Rounds from the site." : "No connection: built-in rounds.");
#else
  Serial.println("Built-in rounds.");
#endif
  drawQuestion(rounds[current]);
}

void loop() {
  static bool wasDown = false;
  static uint32_t changed = 0;
  const bool down = digitalRead(PIN_BUTTON) == LOW;
  if (down == wasDown || millis() - changed < 40) return;  // debounce
  changed = millis();
  wasDown = down;
  if (!down) return;
  answered = !answered;
  if (!answered) current = (current + 1) % roundCount;
  answered ? drawAnswer(rounds[current]) : drawQuestion(rounds[current]);
}
