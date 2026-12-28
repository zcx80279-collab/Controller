/**
 * RoundMacroController V2 - ESP32-S3 Firmware Entry Point
 * Target: Guition JC3636W518C (ESP32-S3R8, 16MB Flash, 8MB PSRAM, 360x360 Round Touch)
 */

#include <Arduino.h>
#include "board_config.h"
#include "protocol.h"
#include "config_manager.h"
#include "image_manager.h"
#include "display_manager.h"
#include "touch_manager.h"
#include "macro_engine.h"
#include "device_manager.h"
#include "diagnostics_manager.h"
#include "wifi_manager.h"

#if RMC_ENABLE_USB_HID
#include "USB.h"
#endif

static ProtocolHandler    g_protocol;
static ProtocolHandler    g_wifiProtocol;
static ConfigManager      g_config;
static ImageManager       g_images;
static DisplayManager     g_display;
static TouchManager       g_touch;
static MacroEngine        g_macro;
static DeviceManager      g_device;
static DiagnosticsManager g_diagnostics;
static WifiManager        g_wifi;

static unsigned long g_highlightResetAtMs = 0;
static unsigned long g_pageIndicatorUntilMs = 0;

static bool     g_pomoRunning = false;
static bool     g_pomoIsBreak = false;
static uint32_t g_pomoRemainingSec = 25 * 60;
static uint32_t g_pomoTotalSec = 25 * 60;
static unsigned long g_pomoLastTickMs = 0;

static uint32_t getPomodoroFocusSec() {
  return static_cast<uint32_t>(g_config.getCurrent().pomodoroFocusMin) * 60UL;
}

static uint32_t getPomodoroBreakSec() {
  return static_cast<uint32_t>(g_config.getCurrent().pomodoroBreakMin) * 60UL;
}

static void syncPomodoroDurationIfIdle() {
  if (!g_pomoRunning) {
    g_pomoTotalSec = g_pomoIsBreak ? getPomodoroBreakSec() : getPomodoroFocusSec();
    g_pomoRemainingSec = g_pomoTotalSec;
  }
}

static void appendImageMetadata(JsonObject& data) {
  data["activePageIndex"] = g_config.getCurrent().activePageIndex;
  JsonArray ids = data["pageImageIds"].to<JsonArray>();
  for (int p = 1; p <= RMC_IMAGE_MAX_PAGES; ++p) {
    ids.add(g_images.getPageImageId(p));
  }
}

static void renderCurrentMode(bool showPageIndicator = false) {
  ControllerInputMode mode = g_touch.getMode();
  if (mode == ControllerInputMode::MOUSE_MODE) {
    g_display.renderMouseMode(g_config.getCurrent(), 180, 180, "TOUCHPAD");
  } else if (mode == ControllerInputMode::POMODORO_MODE) {
    g_display.renderPomodoroMode(g_config.getCurrent(), g_pomoRemainingSec, g_pomoTotalSec, g_pomoRunning, g_pomoIsBreak);
  } else if (mode == ControllerInputMode::CALENDAR_MODE) {
    g_display.renderCalendarMode(g_config.getCurrent(), &g_images);
  } else {
    g_display.render(g_config.getCurrent(), &g_images, -1, showPageIndicator);
  }
}

static void handleProtocolMessage(ProtocolHandler& sender, const JsonDocument& doc) {
  const char* reqId = doc["requestId"] | "unknown";
  const char* cmd   = doc["command"] | "";

  if (strcmp(cmd, "HELLO") == 0) {
    sender.sendAck(reqId, "HELLO_OK");
    return;
  }

  if (strcmp(cmd, "GET_INFO") == 0) {
    JsonDocument resp;
    resp["version"] = RMC_PROTOCOL_VERSION;
    resp["requestId"] = reqId;
    resp["command"] = "ACK";
    resp["timestampMs"] = millis();
    JsonObject data = resp["data"].to<JsonObject>();
    g_device.populateInfo(data, g_macro.isHidReady());
    appendImageMetadata(data);
    sender.sendFrame(resp);
    return;
  }

  if (strcmp(cmd, "GET_STATUS") == 0) {
    JsonDocument resp;
    resp["version"] = RMC_PROTOCOL_VERSION;
    resp["requestId"] = reqId;
    resp["command"] = "ACK";
    resp["timestampMs"] = millis();
    JsonObject data = resp["data"].to<JsonObject>();
    g_device.populateStatus(data, g_config, g_display, g_touch, g_macro, g_diagnostics);
    appendImageMetadata(data);
    sender.sendFrame(resp);
    return;
  }

  if (strcmp(cmd, "SET_CONFIG") == 0) {
    JsonObjectConst cfgObj = doc["data"]["config"].as<JsonObjectConst>();
    if (cfgObj.isNull()) {
      g_diagnostics.recordError("ERR_BAD_CONFIG", "Missing data.config object");
      sender.sendError(reqId, "ERR_BAD_CONFIG", "Missing data.config object", true);
      return;
    }

    String err;
    if (!g_config.applyAndSave(cfgObj, err)) {
      g_diagnostics.recordError("ERR_CONFIG_SAVE", err.c_str());
      sender.sendError(reqId, "ERR_CONFIG_SAVE", err.c_str(), true);
      return;
    }

    g_diagnostics.clearError();
    g_macro.setTestMode(g_config.getCurrent().testMode);
    syncPomodoroDurationIfIdle();
    renderCurrentMode();
    sender.sendAck(reqId, "CONFIG_APPLIED");
    return;
  }

  if (strcmp(cmd, "GET_CONFIG") == 0) {
    JsonDocument resp;
    resp["version"] = RMC_PROTOCOL_VERSION;
    resp["requestId"] = reqId;
    resp["command"] = "ACK";
    resp["timestampMs"] = millis();

    String raw = g_config.getRawConfigJson();
    if (raw.length() > 0) {
      JsonDocument parsedCfg;
      if (deserializeJson(parsedCfg, raw) == DeserializationError::Ok) {
        resp["data"]["config"] = parsedCfg.as<JsonVariant>();
      }
    }
    sender.sendFrame(resp);
    return;
  }

  if (strcmp(cmd, "RESET_CONFIG") == 0) {
    bool confirmed = doc["data"]["confirm"] | false;
    if (!confirmed) {
      sender.sendError(reqId, "ERR_CONFIRM_REQUIRED", "RESET_CONFIG requires data.confirm=true", true);
      return;
    }

    String err;
    if (!g_config.resetStoredConfig(err)) {
      g_diagnostics.recordError("ERR_RESET_FAILED", err.c_str());
      sender.sendError(reqId, "ERR_RESET_FAILED", err.c_str(), true);
      return;
    }

    g_images.clearAllImages();
    g_diagnostics.clearError();
    g_macro.setTestMode(g_config.getCurrent().testMode);
    g_pomoRunning = false;
    g_pomoIsBreak = false;
    syncPomodoroDurationIfIdle();
    renderCurrentMode();
    sender.sendAck(reqId, "CONFIG_RESET");
    return;
  }

  if (strcmp(cmd, "IMAGE_UPLOAD_BEGIN") == 0) {
    int pageIndex = doc["data"]["pageIndex"] | 0;
    String imageId = doc["data"]["imageId"] | "";
    uint32_t totalBytes = doc["data"]["totalBytes"] | 0UL;
    uint32_t crc32 = doc["data"]["crc32"] | 0UL;
    String err;
    if (!g_images.beginUpload(pageIndex, imageId, totalBytes, crc32, err)) {
      sender.sendError(reqId, "ERR_IMAGE_BEGIN", err.c_str(), true);
      return;
    }
    sender.sendAck(reqId, "IMAGE_UPLOAD_STARTED");
    return;
  }

  if (strcmp(cmd, "IMAGE_UPLOAD_CHUNK") == 0) {
    int pageIndex = doc["data"]["pageIndex"] | 0;
    uint32_t chunkIndex = doc["data"]["chunkIndex"] | 0UL;
    const char* b64 = doc["data"]["data"] | "";
    String err;
    if (!g_images.writeChunk(pageIndex, chunkIndex, b64, err)) {
      sender.sendError(reqId, "ERR_IMAGE_CHUNK", err.c_str(), true);
      return;
    }
    sender.sendAck(reqId, "IMAGE_CHUNK_OK");
    return;
  }

  if (strcmp(cmd, "IMAGE_UPLOAD_END") == 0) {
    int pageIndex = doc["data"]["pageIndex"] | 0;
    String imageId = doc["data"]["imageId"] | "";
    uint32_t crc32 = doc["data"]["crc32"] | 0UL;
    String err;
    if (!g_images.finishUpload(pageIndex, imageId, crc32, err)) {
      sender.sendError(reqId, "ERR_IMAGE_END", err.c_str(), true);
      return;
    }
    if (pageIndex == g_config.getCurrent().activePageIndex ||
        (pageIndex == 4 && g_touch.getMode() == ControllerInputMode::CALENDAR_MODE)) {
      renderCurrentMode();
    }
    sender.sendAck(reqId, "IMAGE_APPLIED");
    return;
  }

  if (strcmp(cmd, "IMAGE_CLEAR") == 0) {
    int pageIndex = doc["data"]["pageIndex"] | 0;
    String err;
    if (!g_images.clearPageImage(pageIndex, err)) {
      sender.sendError(reqId, "ERR_IMAGE_CLEAR", err.c_str(), true);
      return;
    }
    if (pageIndex == g_config.getCurrent().activePageIndex ||
        (pageIndex == 4 && g_touch.getMode() == ControllerInputMode::CALENDAR_MODE)) {
      renderCurrentMode();
    }
    sender.sendAck(reqId, "IMAGE_CLEARED");
    return;
  }

  if (strcmp(cmd, "WIFI_SCAN") == 0) {
    JsonDocument resp;
    resp["version"] = RMC_PROTOCOL_VERSION;
    resp["requestId"] = reqId;
    resp["command"] = "ACK";
    resp["timestampMs"] = millis();
    JsonArray networks = resp["data"]["networks"].to<JsonArray>();
    String err;
    if (!g_wifi.scanNetworks(networks, err)) {
      sender.sendError(reqId, "ERR_WIFI_SCAN", err.c_str(), true);
      return;
    }
    sender.sendFrame(resp);
    return;
  }

  if (strcmp(cmd, "WIFI_GET_STATUS") == 0) {
    JsonDocument resp;
    resp["version"] = RMC_PROTOCOL_VERSION;
    resp["requestId"] = reqId;
    resp["command"] = "ACK";
    resp["timestampMs"] = millis();
    JsonObject wifiObj = resp["data"]["wifi"].to<JsonObject>();
    g_wifi.populateStatus(wifiObj);
    sender.sendFrame(resp);
    return;
  }

  if (strcmp(cmd, "WIFI_SET_CONFIG") == 0) {
    String ssid = doc["data"]["ssid"] | "";
    String password = doc["data"]["password"] | "";
    bool autoConnect = doc["data"]["autoConnect"] | true;
    String err;
    if (!g_wifi.connectAndSave(ssid, password, autoConnect, err)) {
      sender.sendError(reqId, "ERR_WIFI_CONNECT", err.c_str(), true);
      return;
    }
    JsonDocument resp;
    resp["version"] = RMC_PROTOCOL_VERSION;
    resp["requestId"] = reqId;
    resp["command"] = "ACK";
    resp["timestampMs"] = millis();
    JsonObject wifiObj = resp["data"]["wifi"].to<JsonObject>();
    g_wifi.populateStatus(wifiObj);
    sender.sendFrame(resp);
    return;
  }

  if (strcmp(cmd, "WIFI_DISCONNECT") == 0) {
    bool clearSaved = doc["data"]["clear"] | false;
    g_wifi.disconnectAndClear(clearSaved);
    JsonDocument resp;
    resp["version"] = RMC_PROTOCOL_VERSION;
    resp["requestId"] = reqId;
    resp["command"] = "ACK";
    resp["timestampMs"] = millis();
    JsonObject wifiObj = resp["data"]["wifi"].to<JsonObject>();
    g_wifi.populateStatus(wifiObj);
    sender.sendFrame(resp);
    return;
  }

  sender.sendError(reqId, "ERR_UNKNOWN_CMD", "Unsupported protocol command", true);
}

void setup() {
  // 1. Initialize Diagnostics & Device Identity
  g_diagnostics.begin();
  g_device.begin();

  // 2. Initialize Macro Engine (HID Keyboard + HID Mouse + PC_AGENT Bridge) before USB.begin()
  g_macro.begin(&g_protocol);

  // 3. Initialize Native USB (CDC + optional TinyUSB HID Keyboard & Mouse Composite)
#if RMC_ENABLE_USB_HID
  USB.productName(RMC_DEVICE_NAME);
  USB.manufacturerName("RoundMacroController");
  USB.begin();
#endif
  Serial.begin(115200);
#if RMC_ENABLE_USB_HID && ARDUINO_USB_CDC_ON_BOOT && !ARDUINO_USB_MODE
  Serial.enableReboot(true);
#endif
  g_protocol.begin(&Serial, handleProtocolMessage);
  g_wifiProtocol.begin(nullptr, handleProtocolMessage);
  g_macro.setSecondaryProtocol(&g_wifiProtocol);

  // 4. Initialize LittleFS Storage, Load Persisted Multi-Page Config & PSRAM Page Images
  if (!g_config.begin()) {
    g_diagnostics.recordError("WARN_NO_STORED_CONFIG", "Loaded fallback defaults");
  }
  g_images.begin();
  g_wifi.begin();
  g_macro.setTestMode(g_config.getCurrent().testMode);
  syncPomodoroDurationIfIdle();

  // 5. Initialize 360x360 Display (ST77916 QSPI) & Capacitive Touch (CST816S I2C)
  if (!g_display.begin()) {
    g_diagnostics.recordError("ERR_DISPLAY_INIT", "ST77916 init failed — verify board_config.h pins");
  } else {
    g_display.render(g_config.getCurrent(), &g_images);
  }

  if (!g_touch.begin()) {
    g_diagnostics.recordError("ERR_TOUCH_INIT", "CST816S I2C 0x15 not detected — verify SDA/SCL/RST");
  }
}

void loop() {
  // 1. Process incoming USB CDC & Wi-Fi TCP Protocol V2 frames
  g_protocol.poll();
  g_wifi.update();
  g_wifiProtocol.setStream(g_wifi.getClient());
  g_wifiProtocol.poll();

  // 2. Step non-blocking macro execution state machine
  g_macro.update();

  // 3. Poll capacitive touchscreen for Macro buttons, Swipes, Center 3-tap, or Mouse actions
  const auto& cfg = g_config.getCurrent();
  TouchInteractionEvent evt = g_touch.pollInteraction(cfg);

  switch (evt.type) {
    case TouchGestureType::MODE_TOGGLED:
      g_highlightResetAtMs = 0;
      g_pageIndicatorUntilMs = 0;
      if (evt.currentMode == ControllerInputMode::MOUSE_MODE) {
        g_display.renderMouseMode(cfg, 180, 180, "MOUSE MODE");
      } else {
        g_display.render(cfg, &g_images, -1, false);
      }
      break;

    case TouchGestureType::PAGE_SWIPE_NEXT:
      if (g_config.switchActivePage(+1)) {
        g_highlightResetAtMs = 0;
        g_pageIndicatorUntilMs = millis() + 1500;
        g_display.render(g_config.getCurrent(), &g_images, -1, true);
      }
      break;

    case TouchGestureType::PAGE_SWIPE_PREV:
      if (g_config.switchActivePage(-1)) {
        g_highlightResetAtMs = 0;
        g_pageIndicatorUntilMs = millis() + 1500;
        g_display.render(g_config.getCurrent(), &g_images, -1, true);
      }
      break;

    case TouchGestureType::MACRO_BUTTON_PRESS:
      for (const auto& btn : cfg.buttons) {
        if (btn.slotIndex == evt.pressedSlot) {
          if (btn.touchFeedback) {
            g_display.setPressedSlot(cfg, &g_images, evt.pressedSlot);
            g_highlightResetAtMs = millis() + 180;
          }
          g_macro.triggerButton(btn);
          break;
        }
      }
      break;

    case TouchGestureType::MOUSE_MOVE: {
      int8_t speed = static_cast<int8_t>(cfg.mouseCursorSpeed > 0 ? cfg.mouseCursorSpeed : 2);
      g_macro.moveMouse(static_cast<int8_t>(evt.dx * speed), static_cast<int8_t>(evt.dy * speed));
      break;
    }

    case TouchGestureType::MOUSE_LEFT_CLICK:
      g_macro.clickMouseLeft();
      g_display.renderMouseMode(cfg, evt.x, evt.y, "LEFT CLICK");
      break;

    case TouchGestureType::MOUSE_RIGHT_CLICK:
      g_macro.clickMouseRight();
      g_display.renderMouseMode(cfg, evt.x, evt.y, "RIGHT CLICK");
      break;

    case TouchGestureType::EDGE_SWIPE_TO_POMODORO:
    case TouchGestureType::EDGE_SWIPE_TO_MACRO:
    case TouchGestureType::SUBMODE_SWIPE_NEXT:
    case TouchGestureType::SUBMODE_SWIPE_PREV:
      g_highlightResetAtMs = 0;
      g_pageIndicatorUntilMs = 0;
      renderCurrentMode();
      break;

    case TouchGestureType::POMODORO_TAP:
      if (evt.x >= 124 && evt.x <= 236 && evt.y >= 244 && evt.y <= 290) {
        // RESET button tapped
        g_pomoRunning = false;
        g_pomoTotalSec = g_pomoIsBreak ? getPomodoroBreakSec() : getPomodoroFocusSec();
        g_pomoRemainingSec = g_pomoTotalSec;
      } else {
        // Toggle start/pause
        g_pomoRunning = !g_pomoRunning;
        g_pomoLastTickMs = millis();
      }
      g_display.renderPomodoroMode(cfg, g_pomoRemainingSec, g_pomoTotalSec, g_pomoRunning, g_pomoIsBreak);
      break;

    case TouchGestureType::NONE:
    default:
      break;
  }

  // 4. Clear visual press highlight in Macro Mode without blocking
  if (g_highlightResetAtMs > 0 && millis() >= g_highlightResetAtMs) {
    g_highlightResetAtMs = 0;
    if (g_touch.getMode() == ControllerInputMode::MACRO_MODE) {
      g_display.setPressedSlot(g_config.getCurrent(), &g_images, -1);
    }
  }

  // 5. Hide temporary page indicator dots after 1.5s
  if (g_pageIndicatorUntilMs > 0 && millis() >= g_pageIndicatorUntilMs) {
    g_pageIndicatorUntilMs = 0;
    if (g_touch.getMode() == ControllerInputMode::MACRO_MODE) {
      g_display.render(g_config.getCurrent(), &g_images, -1, false);
    }
  }

  // 6. Pomodoro 1-second timer tick (non-blocking)
  if (g_pomoRunning && (millis() - g_pomoLastTickMs) >= 1000UL) {
    g_pomoLastTickMs += 1000UL;
    if (g_pomoRemainingSec > 0) {
      g_pomoRemainingSec--;
    }
    if (g_pomoRemainingSec == 0) {
      g_pomoIsBreak = !g_pomoIsBreak;
      g_pomoTotalSec = g_pomoIsBreak ? getPomodoroBreakSec() : getPomodoroFocusSec();
      g_pomoRemainingSec = g_pomoTotalSec;
      g_pomoRunning = false;
    }
    if (g_touch.getMode() == ControllerInputMode::POMODORO_MODE) {
      g_display.renderPomodoroMode(
          g_config.getCurrent(), g_pomoRemainingSec, g_pomoTotalSec, g_pomoRunning, g_pomoIsBreak);
    }
  }
}
