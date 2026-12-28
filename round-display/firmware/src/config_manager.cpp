#include "config_manager.h"
#include <LittleFS.h>

static const char* CONFIG_PRIMARY_PATH = "/rmc_config.json";
static const char* CONFIG_BACKUP_PATH  = "/rmc_config.bak";
static const char* CONFIG_TEMP_PATH    = "/rmc_config.tmp";

uint16_t ConfigManager::hexToRgb565(const char* hex) {
  if (!hex || hex[0] != '#' || strlen(hex) < 7) {
    return 0x18E3; // Default dark slate
  }
  uint32_t rgb = strtoul(hex + 1, nullptr, 16);
  uint8_t r = (rgb >> 16) & 0xFF;
  uint8_t g = (rgb >> 8) & 0xFF;
  uint8_t b = rgb & 0xFF;
  return static_cast<uint16_t>(((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3));
}

uint8_t ConfigManager::parseZoneStyle(const char* styleStr) {
  if (!styleStr) return ZONE_STYLE_INVISIBLE;
  if (strcmp(styleStr, "OUTLINE") == 0) return ZONE_STYLE_OUTLINE;
  if (strcmp(styleStr, "TINTED") == 0) return ZONE_STYLE_TINTED;
  if (strcmp(styleStr, "SOLID") == 0) return ZONE_STYLE_SOLID;
  return ZONE_STYLE_INVISIBLE;
}

void ConfigManager::parseButtonsArray(
    const JsonArrayConst& buttonsArr,
    std::vector<FirmwareButton>& outBtns) {
  outBtns.clear();
  for (JsonObjectConst bObj : buttonsArr) {
    if (outBtns.size() >= 24) break;
    FirmwareButton btn;
    btn.slotIndex = bObj["slot"] | 0;
    btn.label = bObj["label"] | "";
    btn.color565 = hexToRgb565(bObj["color"] | "#1E293B");
    btn.enabled = bObj["enabled"] | true;
    btn.macroId = bObj["macroId"].isNull() ? "" : (bObj["macroId"] | "");
    btn.executionMode = bObj["mode"] | "DEVICE_HID";
    btn.zoneStyle = parseZoneStyle(bObj["style"] | "INVISIBLE");
    btn.touchFeedback = bObj["touchFeedback"] | true;
    btn.showLabel = bObj["showLabel"] | false;

    if (bObj["rect"].is<JsonObjectConst>()) {
      JsonObjectConst r = bObj["rect"].as<JsonObjectConst>();
      btn.hasRect = true;
      btn.x = constrain(static_cast<int16_t>(r["x"] | 0), 0, 359);
      btn.y = constrain(static_cast<int16_t>(r["y"] | 0), 0, 359);
      btn.w = constrain(static_cast<int16_t>(r["w"] | 64), 16, 360);
      btn.h = constrain(static_cast<int16_t>(r["h"] | 64), 16, 360);
    }

    JsonArrayConst stepsArr = bObj["steps"].as<JsonArrayConst>();
    if (!stepsArr.isNull()) {
      for (JsonObjectConst sObj : stepsArr) {
        if (btn.steps.size() >= 32) break;
        const char* t = sObj["t"] | "";
        FirmwareMacroStep st{};
        if (strcmp(t, "DELAY") == 0) {
          st.type = FirmwareMacroStep::DELAY;
          uint16_t ms = sObj["ms"] | 50;
          st.delayMs = constrain(ms, 10, 10000);
        } else if (strcmp(t, "COMBO") == 0) {
          st.type = FirmwareMacroStep::COMBO;
          st.hidUsageId = sObj["hid"] | 0;
          st.modifiers = sObj["mod"] | 0;
        } else {
          st.type = FirmwareMacroStep::TAP;
          st.hidUsageId = sObj["hid"] | 0;
          st.modifiers = 0;
        }
        btn.steps.push_back(st);
      }
    }
    outBtns.push_back(btn);
  }
}

void ConfigManager::syncActivePageMirror(FirmwareDeviceConfig& cfg) {
  if (cfg.pages.empty()) return;
  int idx = constrain(cfg.activePageIndex, 1, static_cast<int>(cfg.pages.size()));
  cfg.activePageIndex = idx;
  const FirmwarePageConfig& page = cfg.pages[idx - 1];
  cfg.layout = page.layout;
  cfg.backgroundColor565 = page.backgroundColor565;
  cfg.backgroundImageId = page.backgroundImageId;
  cfg.buttons = page.buttons;
}

bool ConfigManager::begin() {
  if (!LittleFS.begin(true)) {
    loadFallbackDefaults();
    return false;
  }
  return loadFromStorage();
}

void ConfigManager::loadFallbackDefaults() {
  _current = FirmwareDeviceConfig();
  _current.schemaVersion = "2.2.0";
  _current.profileId = "factory-default";
  _current.profileName = "기본 대기 화면";
  _current.layout = "RADIAL_6_CENTER";
  _current.backgroundColor565 = hexToRgb565("#0F172A");
  _current.activePageIndex = 1;
  _current.circularTransition = true;
  _current.testMode = false;
  _current.mouseCursorSpeed = 2;
  _current.pomodoroFocusMin = 25;
  _current.pomodoroBreakMin = 5;
  _current.loadedFromStorage = false;
  _rawJson = "";

  FirmwarePageConfig p1;
  p1.slotIndex = 1;
  p1.name = "슬롯 1";
  p1.layout = "RADIAL_6_CENTER";
  p1.backgroundColor565 = hexToRgb565("#0F172A");

  for (int i = 1; i <= 6; ++i) {
    FirmwareButton btn;
    btn.slotIndex = i;
    btn.label = String("BTN ") + String(i);
    btn.color565 = hexToRgb565("#1E293B");
    btn.enabled = true;
    btn.macroId = "";
    btn.executionMode = "DEVICE_HID";
    btn.touchFeedback = true;
    p1.buttons.push_back(btn);
  }

  _current.pages.push_back(p1);
  syncActivePageMirror(_current);
}

bool ConfigManager::loadFromStorage() {
  const char* candidates[2] = { CONFIG_PRIMARY_PATH, CONFIG_BACKUP_PATH };
  for (int i = 0; i < 2; ++i) {
    if (!LittleFS.exists(candidates[i])) continue;

    File file = LittleFS.open(candidates[i], "r");
    if (!file) continue;

    String content = file.readString();
    file.close();

    FirmwareDeviceConfig parsed;
    String err;
    if (parseConfigJson(content, parsed, err)) {
      parsed.loadedFromStorage = true;
      _current = parsed;
      _rawJson = content;
      return true;
    }
  }

  loadFallbackDefaults();
  return false;
}

bool ConfigManager::parseConfigJson(const String& jsonStr, FirmwareDeviceConfig& outCfg, String& errorOut) {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, jsonStr);
  if (err) {
    errorOut = String("JSON parse error: ") + err.c_str();
    return false;
  }

  const char* schema = doc["schemaVersion"] | "";
  if (strncmp(schema, "2.", 2) != 0) {
    errorOut = "Unsupported schemaVersion (expected 2.x)";
    return false;
  }

  outCfg = FirmwareDeviceConfig();
  outCfg.schemaVersion = schema;
  outCfg.profileId = doc["profileId"] | "unknown";
  outCfg.profileName = doc["profileName"] | "Profile";
  outCfg.layout = doc["layout"] | "RADIAL_6_CENTER";
  outCfg.backgroundColor565 = hexToRgb565(doc["backgroundColor"] | "#0F172A");
  outCfg.backgroundImageId = doc["backgroundImageId"].isNull() ? "" : (doc["backgroundImageId"] | "");
  outCfg.activePageIndex = constrain(doc["activePageIndex"] | 1, 1, 3);
  const char* transMode = doc["slotTransitionMode"] | "CIRCULAR";
  outCfg.circularTransition = (strcmp(transMode, "STOP_AT_ENDS") != 0);
  outCfg.testMode = doc["testMode"] | false;
  outCfg.mouseCursorSpeed = constrain(doc["mouseCursorSpeed"] | 2, 1, 5);
  outCfg.pomodoroFocusMin = static_cast<uint16_t>(constrain(doc["pomodoroFocusMin"] | 25, 1, 180));
  outCfg.pomodoroBreakMin = static_cast<uint16_t>(constrain(doc["pomodoroBreakMin"] | 5, 1, 60));

  JsonArrayConst pagesArr = doc["pages"].as<JsonArrayConst>();
  if (!pagesArr.isNull() && pagesArr.size() > 0) {
    int pageNum = 1;
    for (JsonObjectConst pObj : pagesArr) {
      if (outCfg.pages.size() >= 3) break;
      FirmwarePageConfig page;
      page.slotIndex = pObj["slotIndex"] | pageNum;
      page.name = pObj["name"] | "";
      if (page.name.length() == 0) {
        page.name = String("Page ") + String(pageNum);
      }
      page.layout = pObj["layout"] | outCfg.layout.c_str();
      page.backgroundColor565 = hexToRgb565(pObj["backgroundColor"] | "#0F172A");
      page.backgroundImageId = pObj["backgroundImageId"].isNull() ? "" : (pObj["backgroundImageId"] | "");
      JsonArrayConst pBtns = pObj["buttons"].as<JsonArrayConst>();
      if (!pBtns.isNull()) {
        parseButtonsArray(pBtns, page.buttons);
      }
      outCfg.pages.push_back(page);
      pageNum++;
    }
    syncActivePageMirror(outCfg);
    return true;
  }

  // Backward compatibility: single-page v2.0 / v2.1 payload
  JsonArrayConst buttonsArr = doc["buttons"].as<JsonArrayConst>();
  if (buttonsArr.isNull() || (outCfg.layout != "CUSTOM_ZONES" && buttonsArr.size() == 0)) {
    errorOut = "Invalid buttons array";
    return false;
  }

  FirmwarePageConfig singlePage;
  singlePage.slotIndex = 1;
  singlePage.name = "Page 1";
  singlePage.layout = outCfg.layout;
  singlePage.backgroundColor565 = outCfg.backgroundColor565;
  singlePage.backgroundImageId = outCfg.backgroundImageId;
  parseButtonsArray(buttonsArr, singlePage.buttons);
  outCfg.pages.push_back(singlePage);
  outCfg.activePageIndex = 1;
  syncActivePageMirror(outCfg);
  return true;
}

bool ConfigManager::switchActivePage(int direction) {
  int total = static_cast<int>(_current.pages.size());
  if (total <= 1) return false;

  int current = _current.activePageIndex;
  int next = current;

  if (direction > 0) {
    if (_current.circularTransition) {
      next = (current % total) + 1;
    } else {
      next = min(total, current + 1);
    }
  } else if (direction < 0) {
    if (_current.circularTransition) {
      next = (current == 1) ? total : (current - 1);
    } else {
      next = max(1, current - 1);
    }
  }

  if (next == current) return false;
  _current.activePageIndex = next;
  syncActivePageMirror(_current);
  return true;
}

bool ConfigManager::applyAndSave(const JsonObjectConst& configObj, String& errorOut) {
  String serialized;
  serializeJson(configObj, serialized);

  // 1. Validate BEFORE touching storage so previous valid config is preserved on error
  FirmwareDeviceConfig validated;
  if (!parseConfigJson(serialized, validated, errorOut)) {
    return false;
  }

  // 2. Write to temporary file first
  File tmpFile = LittleFS.open(CONFIG_TEMP_PATH, "w");
  if (!tmpFile) {
    errorOut = "Failed to open temporary LittleFS config file";
    return false;
  }
  size_t written = tmpFile.print(serialized);
  tmpFile.close();

  if (written != serialized.length()) {
    LittleFS.remove(CONFIG_TEMP_PATH);
    errorOut = "Incomplete write to LittleFS (previous valid config preserved)";
    return false;
  }

  // 3. Rotate existing primary to backup, then promote temp to primary
  if (LittleFS.exists(CONFIG_PRIMARY_PATH)) {
    LittleFS.remove(CONFIG_BACKUP_PATH);
    LittleFS.rename(CONFIG_PRIMARY_PATH, CONFIG_BACKUP_PATH);
  }

  if (!LittleFS.rename(CONFIG_TEMP_PATH, CONFIG_PRIMARY_PATH)) {
    // Roll back backup if rename failed
    if (LittleFS.exists(CONFIG_BACKUP_PATH)) {
      LittleFS.rename(CONFIG_BACKUP_PATH, CONFIG_PRIMARY_PATH);
    }
    errorOut = "Failed to commit config file atomically (rolled back)";
    return false;
  }

  validated.loadedFromStorage = true;
  _current = validated;
  _rawJson = serialized;
  return true;
}

bool ConfigManager::resetStoredConfig(String& errorOut) {
  bool ok = true;
  if (LittleFS.exists(CONFIG_PRIMARY_PATH)) {
    ok = ok && LittleFS.remove(CONFIG_PRIMARY_PATH);
  }
  if (LittleFS.exists(CONFIG_BACKUP_PATH)) {
    ok = ok && LittleFS.remove(CONFIG_BACKUP_PATH);
  }
  if (LittleFS.exists(CONFIG_TEMP_PATH)) {
    LittleFS.remove(CONFIG_TEMP_PATH);
  }

  if (!ok) {
    errorOut = "Failed to delete one or more stored config files";
    return false;
  }

  loadFallbackDefaults();
  return true;
}
