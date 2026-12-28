#include "display_manager.h"
#include "board_config.h"
#include <math.h>

#if RMC_ENABLE_ST77916_DRIVER
#include <Arduino_GFX_Library.h>

// QSPI bus & ST77916 panel driver (Pins from board_config.h — verify on physical JC3636W518C)
static Arduino_DataBus* s_bus = nullptr;
static Arduino_GFX* s_gfx = nullptr;
#endif

static int getOuterCount(const String& layout) {
  if (layout == "RADIAL_4_CENTER") return 4;
  if (layout == "RADIAL_8_CENTER") return 8;
  if (layout == "CUSTOM_ZONES") return 0;
  return 6;
}

uint16_t DisplayManager::blendRgb565(uint16_t bg, uint16_t fg, uint8_t alpha) {
  uint8_t inv = 255 - alpha;
  uint8_t br = (bg >> 11) & 0x1F;
  uint8_t bgG = (bg >> 5) & 0x3F;
  uint8_t bb = bg & 0x1F;

  uint8_t fr = (fg >> 11) & 0x1F;
  uint8_t fgG = (fg >> 5) & 0x3F;
  uint8_t fb = fg & 0x1F;

  uint8_t r = static_cast<uint8_t>((br * inv + fr * alpha) / 255);
  uint8_t g = static_cast<uint8_t>((bgG * inv + fgG * alpha) / 255);
  uint8_t b = static_cast<uint8_t>((bb * inv + fb * alpha) / 255);
  return static_cast<uint16_t>((r << 11) | (g << 5) | b);
}

bool DisplayManager::begin() {
  pinMode(PIN_TFT_BL, OUTPUT);
  digitalWrite(PIN_TFT_BL, HIGH);

#if RMC_ENABLE_ST77916_DRIVER
  s_bus = new Arduino_ESP32QSPI(
      PIN_TFT_CS,
      PIN_TFT_SCK,
      PIN_TFT_D0,
      PIN_TFT_D1,
      PIN_TFT_D2,
      PIN_TFT_D3);

  s_gfx = new Arduino_ST77916(
      s_bus,
      PIN_TFT_RST,
      0 /* rotation */,
      true /* IPS */,
      RMC_DISPLAY_WIDTH,
      RMC_DISPLAY_HEIGHT);

  if (!s_gfx->begin()) {
    _ready = false;
    return false;
  }

  s_gfx->fillScreen(0x0000);
  _ready = true;
  return true;
#else
  _ready = false;
  return false;
#endif
}

void DisplayManager::render(
    const FirmwareDeviceConfig& config,
    const ImageManager* imageMgr,
    int activePressedSlot,
    bool showPageIndicator) {
  _lastPressedSlot = activePressedSlot;
#if RMC_ENABLE_ST77916_DRIVER
  if (!_ready || !s_gfx) return;

  const int cx = RMC_DISPLAY_WIDTH / 2;  // 180
  const int cy = RMC_DISPLAY_HEIGHT / 2; // 180
  const uint16_t* bgBuf =
      (imageMgr && imageMgr->hasPageImage(config.activePageIndex))
          ? imageMgr->getPageBuffer(config.activePageIndex)
          : nullptr;

  if (bgBuf) {
    s_gfx->draw16bitRGBBitmap(0, 0, const_cast<uint16_t*>(bgBuf), RMC_DISPLAY_WIDTH, RMC_DISPLAY_HEIGHT);
  } else {
    s_gfx->fillScreen(config.backgroundColor565);
  }

  if (config.layout == "CUSTOM_ZONES") {
    // Custom Free-Form Rectangular Zones over background + baked PNG icons
    for (const auto& btn : config.buttons) {
      if (!btn.enabled || !btn.hasRect) continue;

      const bool isPressed = (btn.slotIndex == activePressedSlot);
      const uint16_t glowColor = config.testMode ? 0xFD20 : (btn.color565 ? btn.color565 : 0x07FF);

      if (btn.zoneStyle == ZONE_STYLE_SOLID) {
        s_gfx->fillRoundRect(btn.x, btn.y, btn.w, btn.h, 8, btn.color565);
        s_gfx->drawRoundRect(btn.x, btn.y, btn.w, btn.h, 8, 0xFFFF);
      } else if (btn.zoneStyle == ZONE_STYLE_TINTED) {
        if (bgBuf) {
          // Software alpha-blend 40% tint directly from PSRAM background buffer
          const int xEnd = min<int>(RMC_DISPLAY_WIDTH, btn.x + btn.w);
          const int yEnd = min<int>(RMC_DISPLAY_HEIGHT, btn.y + btn.h);
          for (int yy = max<int>(0, btn.y); yy < yEnd; ++yy) {
            for (int xx = max<int>(0, btn.x); xx < xEnd; ++xx) {
              uint16_t px = bgBuf[yy * RMC_DISPLAY_WIDTH + xx];
              s_gfx->drawPixel(xx, yy, blendRgb565(px, btn.color565, 100));
            }
          }
        }
        s_gfx->drawRoundRect(btn.x, btn.y, btn.w, btn.h, 8, btn.color565);
      } else if (btn.zoneStyle == ZONE_STYLE_OUTLINE) {
        s_gfx->drawRoundRect(btn.x, btn.y, btn.w, btn.h, 8, btn.color565);
      }
      // ZONE_STYLE_INVISIBLE draws nothing when idle

      if (btn.showLabel && btn.label.length() > 0) {
        s_gfx->setTextColor(0xFFFF);
        s_gfx->setTextSize(1);
        int16_t tx = btn.x + (btn.w / 2) - static_cast<int16_t>(btn.label.length() * 3);
        int16_t ty = btn.y + (btn.h / 2) - 4;
        s_gfx->setCursor(max<int16_t>(0, tx), max<int16_t>(0, ty));
        s_gfx->print(btn.label.substring(0, 8));
      }

      if (isPressed && btn.touchFeedback) {
        // Crisp 3px border glow feedback on touch
        s_gfx->drawRoundRect(btn.x, btn.y, btn.w, btn.h, 8, glowColor);
        if (btn.w > 4 && btn.h > 4) {
          s_gfx->drawRoundRect(btn.x + 1, btn.y + 1, btn.w - 2, btn.h - 2, 7, 0xFFFF);
          s_gfx->drawRoundRect(btn.x + 2, btn.y + 2, btn.w - 4, btn.h - 4, 6, glowColor);
        }
      }
    }
  } else {
    // Classic Radial Layouts (4 / 6 / 8 buttons)
    const int centerR = 56;
    const int innerR = 64;
    const int outerR = 170;
    const int outerCount = getOuterCount(config.layout);
    const float sweepDeg = 360.0f / static_cast<float>(outerCount);
    const float baseStartDeg = -90.0f - (sweepDeg / 2.0f);

    if (!bgBuf) {
      s_gfx->drawCircle(cx, cy, 174, config.testMode ? 0xFD20 : 0x31A6);
      s_gfx->drawCircle(cx, cy, 46, 0x2965);
      s_gfx->setTextColor(0x6B4D);
      s_gfx->setTextSize(1);
      s_gfx->setCursor(cx - 21, cy - 3);
      s_gfx->print("3x:MOUSE");
    }

    const float padCenterR = (innerR + outerR) / 2.0f;
    const int padRadius = (outerCount == 8) ? 34 : (outerCount == 6 ? 42 : 48);

    for (const auto& btn : config.buttons) {
      const bool isPressed = (btn.slotIndex == activePressedSlot);
      uint16_t fill = btn.color565;
      if (isPressed && btn.touchFeedback) {
        fill = config.testMode ? 0xB2A0 : 0x1D5F;
      } else if (!btn.enabled) {
        fill = 0x18C3;
      }

      if (btn.slotIndex == 0) {
        if (!bgBuf) {
          s_gfx->fillCircle(cx, cy, centerR, fill);
        }
        s_gfx->drawCircle(cx, cy, centerR, (isPressed && btn.touchFeedback) ? 0x07FF : 0x6B4D);
        s_gfx->setTextColor(0xFFFF);
        s_gfx->setTextSize(2);
        int16_t tx = cx - static_cast<int16_t>(btn.label.length() * 6);
        s_gfx->setCursor(tx, cy - 7);
        s_gfx->print(btn.label.substring(0, 8));
      } else if (btn.slotIndex >= 1 && btn.slotIndex <= outerCount) {
        float midDeg = baseStartDeg + (btn.slotIndex - 1 + 0.5f) * sweepDeg;
        float rad = midDeg * static_cast<float>(M_PI) / 180.0f;
        int bx = cx + static_cast<int>(padCenterR * cosf(rad));
        int by = cy + static_cast<int>(padCenterR * sinf(rad));

        if (!bgBuf) {
          s_gfx->fillCircle(bx, by, padRadius, fill);
          s_gfx->drawCircle(bx, by, padRadius, 0x6B4D);
          s_gfx->setTextColor(0xFFFF);
          s_gfx->setTextSize(1);
          int16_t tx = bx - static_cast<int16_t>(btn.label.length() * 3);
          s_gfx->setCursor(tx, by - 4);
          s_gfx->print(btn.label.substring(0, 8));
        } else if (isPressed && btn.touchFeedback) {
          s_gfx->drawCircle(bx, by, padRadius, 0x07FF);
          s_gfx->drawCircle(bx, by, padRadius - 1, 0xFFFF);
        }
      }
    }
  }

  // Brief bottom page indicator dots after swipe page switch
  if (showPageIndicator && config.pages.size() > 1) {
    const int count = static_cast<int>(config.pages.size());
    const int spacing = 14;
    const int startX = cx - ((count - 1) * spacing) / 2;
    const int dotY = 340;
    for (int i = 0; i < count; ++i) {
      bool active = (i + 1 == config.activePageIndex);
      s_gfx->fillCircle(startX + i * spacing, dotY, active ? 4 : 3, active ? 0x07FF : 0x6B4D);
    }
  }
#else
  (void)config;
  (void)imageMgr;
  (void)showPageIndicator;
#endif
}

void DisplayManager::renderMouseMode(
    const FirmwareDeviceConfig& config,
    int16_t cursorX,
    int16_t cursorY,
    const char* actionLabel) {
#if RMC_ENABLE_ST77916_DRIVER
  if (!_ready || !s_gfx) return;

  const int cx = RMC_DISPLAY_WIDTH / 2;
  const int cy = RMC_DISPLAY_HEIGHT / 2;

  s_gfx->fillScreen(config.backgroundColor565 ? config.backgroundColor565 : 0x0842);

  const uint16_t neonPrimary = config.testMode ? 0xFD20 : 0x07FF;
  const uint16_t neonSecondary = 0xA15F;
  const uint16_t gridDim = 0x2126;

  s_gfx->drawCircle(cx, cy, 174, neonPrimary);
  s_gfx->drawCircle(cx, cy, 172, neonSecondary);
  s_gfx->drawCircle(cx, cy, 124, gridDim);

  s_gfx->drawFastHLine(24, cy, 312, gridDim);
  s_gfx->drawFastVLine(cx, 24, 312, gridDim);
  s_gfx->drawCircle(cx, cy, 60, neonSecondary);

  s_gfx->setTextColor(neonPrimary);
  s_gfx->setTextSize(2);
  s_gfx->setCursor(cx - 60, 42);
  s_gfx->print("MOUSE MODE");

  s_gfx->setTextColor(0xBDD7);
  s_gfx->setTextSize(1);
  s_gfx->setCursor(cx - 72, 68);
  s_gfx->print("1x:L-CLK 2x:R-CLK DRAG:MV");

  s_gfx->setTextColor(neonSecondary);
  s_gfx->setCursor(cx - 30, cy - 8);
  s_gfx->print("3x TAP");
  s_gfx->setCursor(cx - 33, cy + 4);
  s_gfx->print("MACRO MODE");

  if (actionLabel) {
    s_gfx->setTextColor(0xFFFF);
    s_gfx->setTextSize(1);
    int16_t tx = cx - static_cast<int16_t>(strlen(actionLabel) * 3);
    s_gfx->setCursor(tx, 304);
    s_gfx->print(actionLabel);
  }

  s_gfx->drawCircle(cursorX, cursorY, 10, neonSecondary);
  s_gfx->fillCircle(cursorX, cursorY, 4, neonPrimary);
#else
  (void)config;
  (void)cursorX;
  (void)cursorY;
  (void)actionLabel;
#endif
}

void DisplayManager::renderPomodoroMode(
    const FirmwareDeviceConfig& config,
    uint32_t remainingSec,
    uint32_t totalSec,
    bool running,
    bool isBreak) {
#if RMC_ENABLE_ST77916_DRIVER
  if (!_ready || !s_gfx) return;

  const int cx = RMC_DISPLAY_WIDTH / 2;
  const int cy = RMC_DISPLAY_HEIGHT / 2;

  s_gfx->fillScreen(0x0842);

  const uint16_t trackColor = 0x18E5;
  const uint16_t activeColor = isBreak ? 0x07FF : 0x5F5A; // Cyan for break, Mint for focus
  const float ratio = (totalSec > 0)
      ? static_cast<float>(remainingSec) / static_cast<float>(totalSec)
      : 0.0f;
  const int sweepDeg = static_cast<int>(ratio * 360.0f);

  // Draw circular track & progress ring
  for (int deg = 0; deg < 360; deg += 2) {
    float rad = static_cast<float>(deg - 90) * 0.01745329f;
    uint16_t c = (deg <= sweepDeg) ? activeColor : trackColor;
    for (int r = 162; r <= 170; ++r) {
      int px = cx + static_cast<int>(cosf(rad) * r);
      int py = cy + static_cast<int>(sinf(rad) * r);
      s_gfx->drawPixel(px, py, c);
    }
  }

  s_gfx->setTextColor(0x94B2);
  s_gfx->setTextSize(2);
  const char* title = isBreak ? "BREAK TIME" : "POMODORO";
  s_gfx->setCursor(cx - static_cast<int16_t>(strlen(title) * 6), 62);
  s_gfx->print(title);

  char timeBuf[16];
  uint32_t mins = remainingSec / 60;
  uint32_t secs = remainingSec % 60;
  snprintf(timeBuf, sizeof(timeBuf), "%02lu:%02lu",
           static_cast<unsigned long>(mins),
           static_cast<unsigned long>(secs));

  s_gfx->setTextColor(activeColor);
  s_gfx->setTextSize(6);
  s_gfx->setCursor(cx - 90, 128);
  s_gfx->print(timeBuf);

  s_gfx->setTextColor(running ? 0xFFFF : 0xBDD7);
  s_gfx->setTextSize(2);
  const char* stateText = running ? "RUNNING (TAP)" : "PAUSED (TAP)";
  s_gfx->setCursor(cx - static_cast<int16_t>(strlen(stateText) * 6), 196);
  s_gfx->print(stateText);

  // Reset / Switch button area (y: 248..286)
  s_gfx->drawRoundRect(cx - 56, 248, 112, 34, 8, 0x4A69);
  s_gfx->setTextColor(0xDEDB);
  s_gfx->setTextSize(2);
  s_gfx->setCursor(cx - 30, 257);
  s_gfx->print("RESET");

  s_gfx->setTextColor(0x6B4D);
  s_gfx->setTextSize(1);
  s_gfx->setCursor(cx - 60, 306);
  s_gfx->print("L/R SWIPE: CALENDAR");
  s_gfx->setCursor(cx - 57, 320);
  s_gfx->print("EDGE SWIPE: MACROS");
#else
  (void)config;
  (void)remainingSec;
  (void)totalSec;
  (void)running;
  (void)isBreak;
#endif
}

void DisplayManager::renderCalendarMode(
    const FirmwareDeviceConfig& config,
    const ImageManager* imageMgr) {
#if RMC_ENABLE_ST77916_DRIVER
  if (!_ready || !s_gfx) return;

  if (imageMgr && imageMgr->hasPageImage(4)) {
    const uint16_t* buf = imageMgr->getPageBuffer(4);
    if (buf) {
      s_gfx->draw16bitRGBBitmap(0, 0, const_cast<uint16_t*>(buf), RMC_DISPLAY_WIDTH, RMC_DISPLAY_HEIGHT);
      return;
    }
  }

  const int cx = RMC_DISPLAY_WIDTH / 2;
  const int cy = RMC_DISPLAY_HEIGHT / 2;
  s_gfx->fillScreen(0x0842);
  s_gfx->drawCircle(cx, cy, 168, 0x5F5A);
  s_gfx->drawCircle(cx, cy, 166, 0x5F5A);

  s_gfx->setTextColor(0x94B2);
  s_gfx->setTextSize(2);
  s_gfx->setCursor(cx - 60, 88);
  s_gfx->print("NEXT EVENT");

  s_gfx->setTextColor(0x5F5A);
  s_gfx->setTextSize(3);
  s_gfx->setCursor(cx - 63, 146);
  s_gfx->print("NO DATA");

  s_gfx->setTextColor(0xBDD7);
  s_gfx->setTextSize(1);
  s_gfx->setCursor(cx - 66, 206);
  s_gfx->print("Sync Google Calendar");
  s_gfx->setCursor(cx - 48, 222);
  s_gfx->print("from PC App");

  s_gfx->setTextColor(0x6B4D);
  s_gfx->setCursor(cx - 60, 306);
  s_gfx->print("L/R SWIPE: POMODORO");
  s_gfx->setCursor(cx - 57, 320);
  s_gfx->print("EDGE SWIPE: MACROS");
#else
  (void)config;
  (void)imageMgr;
#endif
}

void DisplayManager::setPressedSlot(
    const FirmwareDeviceConfig& config,
    const ImageManager* imageMgr,
    int slotIndex) {
  if (_lastPressedSlot == slotIndex) return;
  render(config, imageMgr, slotIndex, false);
}
