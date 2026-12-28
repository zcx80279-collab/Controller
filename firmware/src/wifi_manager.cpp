#include "wifi_manager.h"
#include <ESPmDNS.h>
#include <LittleFS.h>
#include <vector>

static const char* WIFI_CONFIG_PATH = "/wifi.json";

void WifiManager::begin() {
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.setAutoReconnect(true);

  if (loadConfig() && _autoConnect && _savedSsid.length() > 0) {
    _enabled = true;
    _connecting = true;
    _connectStartedMs = millis();
    _lastError = "";
    WiFi.begin(_savedSsid.c_str(), _savedPassword.c_str());
  }
}

void WifiManager::update() {
  if (_enabled && _connecting) {
    wl_status_t st = WiFi.status();
    if (st == WL_CONNECTED) {
      _connecting = false;
      _lastError = "";
      startServicesIfConnected();
    } else if (st == WL_CONNECT_FAILED || st == WL_NO_SSID_AVAIL) {
      _connecting = false;
      _lastError = (st == WL_NO_SSID_AVAIL) ? "SSID not found" : "Wi-Fi authentication/connection failed";
    } else if (millis() - _connectStartedMs > 15000UL) {
      _connecting = false;
      _lastError = "Wi-Fi connection timed out";
    }
  }

  if (WiFi.status() == WL_CONNECTED) {
    startServicesIfConnected();

    WiFiClient incoming = _server.available();
    if (incoming) {
      if (_client && _client.connected()) {
        _client.stop();
      }
      _client = incoming;
      _client.setNoDelay(true);
    }

    if (_client && !_client.connected()) {
      _client.stop();
    }
  } else {
    if (_client) {
      _client.stop();
    }
  }
}

bool WifiManager::hasClient() {
  return _client && _client.connected();
}

WiFiClient* WifiManager::getClient() {
  return hasClient() ? &_client : nullptr;
}

void WifiManager::dropClient() {
  if (_client) {
    _client.stop();
  }
}

bool WifiManager::isConnected() const {
  return WiFi.status() == WL_CONNECTED;
}

String WifiManager::getSsid() const {
  if (WiFi.status() == WL_CONNECTED) {
    return WiFi.SSID();
  }
  return "";
}

String WifiManager::getIpString() const {
  if (WiFi.status() == WL_CONNECTED) {
    return WiFi.localIP().toString();
  }
  return "";
}

String WifiManager::getMacString() const {
  return WiFi.macAddress();
}

int32_t WifiManager::getRssi() const {
  if (WiFi.status() == WL_CONNECTED) {
    return WiFi.RSSI();
  }
  return 0;
}

void WifiManager::startServicesIfConnected() {
  if (!_serverStarted) {
    _server.begin();
    _server.setNoDelay(true);
    _serverStarted = true;
  }
  if (!_mdnsStarted) {
    if (MDNS.begin(RMC_WIFI_HOSTNAME)) {
      MDNS.addService("roundmacro", "tcp", RMC_WIFI_TCP_PORT);
      _mdnsStarted = true;
    }
  }
}

void WifiManager::stopNetworkServices() {
  dropClient();
  if (_serverStarted) {
    _server.end();
    _serverStarted = false;
  }
  if (_mdnsStarted) {
    MDNS.end();
    _mdnsStarted = false;
  }
}

bool WifiManager::loadConfig() {
  if (!LittleFS.exists(WIFI_CONFIG_PATH)) {
    return false;
  }
  File file = LittleFS.open(WIFI_CONFIG_PATH, "r");
  if (!file) {
    return false;
  }
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, file);
  file.close();
  if (err) {
    return false;
  }
  _savedSsid = doc["ssid"] | "";
  _savedPassword = doc["password"] | "";
  _autoConnect = doc["autoConnect"] | true;
  return true;
}

bool WifiManager::saveConfig(const String& ssid, const String& password, bool autoConnect) {
  JsonDocument doc;
  doc["ssid"] = ssid;
  doc["password"] = password;
  doc["autoConnect"] = autoConnect;

  File file = LittleFS.open("/wifi.tmp", "w");
  if (!file) {
    return false;
  }
  size_t written = serializeJson(doc, file);
  file.close();
  if (written == 0) {
    LittleFS.remove("/wifi.tmp");
    return false;
  }
  if (LittleFS.exists(WIFI_CONFIG_PATH)) {
    LittleFS.remove(WIFI_CONFIG_PATH);
  }
  if (!LittleFS.rename("/wifi.tmp", WIFI_CONFIG_PATH)) {
    LittleFS.remove("/wifi.tmp");
    return false;
  }
  _savedSsid = ssid;
  _savedPassword = password;
  _autoConnect = autoConnect;
  return true;
}

bool WifiManager::connectAndSave(const String& ssid, const String& password, bool autoConnect, String& outError) {
  String trimmedSsid = ssid;
  trimmedSsid.trim();
  if (trimmedSsid.length() == 0 || trimmedSsid.length() > 32) {
    outError = "SSID must be between 1 and 32 characters";
    return false;
  }
  if (password.length() > 64) {
    outError = "Password exceeds 64 characters";
    return false;
  }

  if (!saveConfig(trimmedSsid, password, autoConnect)) {
    outError = "Failed to save Wi-Fi config to LittleFS";
    return false;
  }

  stopNetworkServices();
  WiFi.disconnect(false);
  delay(50);
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.setAutoReconnect(autoConnect);

  _enabled = true;
  _connecting = true;
  _lastError = "";
  _connectStartedMs = millis();
  WiFi.begin(trimmedSsid.c_str(), password.c_str());

  // Wait up to 8 seconds synchronously so USB caller gets immediate IP/status feedback
  unsigned long waitUntil = millis() + 8000UL;
  while (millis() < waitUntil) {
    wl_status_t st = WiFi.status();
    if (st == WL_CONNECTED) {
      _connecting = false;
      _lastError = "";
      startServicesIfConnected();
      return true;
    }
    if (st == WL_CONNECT_FAILED || st == WL_NO_SSID_AVAIL) {
      _connecting = false;
      _lastError = (st == WL_NO_SSID_AVAIL) ? "SSID not found" : "Wi-Fi authentication failed";
      outError = _lastError;
      return false;
    }
    delay(100);
  }

  // Keep connecting in background if still associating
  return true;
}

bool WifiManager::disconnectAndClear(bool clearSaved) {
  stopNetworkServices();
  WiFi.disconnect(true);
  _enabled = false;
  _connecting = false;
  _lastError = "";
  if (clearSaved) {
    _savedSsid = "";
    _savedPassword = "";
    _autoConnect = false;
    if (LittleFS.exists(WIFI_CONFIG_PATH)) {
      LittleFS.remove(WIFI_CONFIG_PATH);
    }
  }
  return true;
}

bool WifiManager::scanNetworks(JsonArray& outNetworks, String& outError) {
  WiFi.mode(WIFI_STA);
  WiFi.scanDelete();
  delay(80);
  int count = WiFi.scanNetworks(false, false);
  if (count < 0) {
    // Retry once after brief settle in case Wi-Fi radio was busy associating
    WiFi.scanDelete();
    delay(200);
    count = WiFi.scanNetworks(false, false);
  }
  if (count < 0) {
    outError = "Wi-Fi scan failed (code=" + String(count) + ")";
    return false;
  }

  struct ApEntry {
    String ssid;
    int32_t rssi;
    bool secure;
  };
  std::vector<ApEntry> entries;

  for (int i = 0; i < count; ++i) {
    String ssid = WiFi.SSID(i);
    if (ssid.length() == 0) continue;
    int32_t rssi = WiFi.RSSI(i);
    bool secure = (WiFi.encryptionType(i) != WIFI_AUTH_OPEN);

    bool found = false;
    for (auto& existing : entries) {
      if (existing.ssid == ssid) {
        if (rssi > existing.rssi) {
          existing.rssi = rssi;
          existing.secure = secure;
        }
        found = true;
        break;
      }
    }
    if (!found) {
      entries.push_back({ssid, rssi, secure});
    }
  }
  WiFi.scanDelete();

  // Sort descending by RSSI
  for (size_t i = 0; i < entries.size(); ++i) {
    for (size_t j = i + 1; j < entries.size(); ++j) {
      if (entries[j].rssi > entries[i].rssi) {
        ApEntry tmp = entries[i];
        entries[i] = entries[j];
        entries[j] = tmp;
      }
    }
  }

  size_t limit = entries.size() > 15 ? 15 : entries.size();
  for (size_t i = 0; i < limit; ++i) {
    JsonObject obj = outNetworks.add<JsonObject>();
    obj["ssid"] = entries[i].ssid;
    obj["rssi"] = entries[i].rssi;
    obj["secure"] = entries[i].secure;
  }
  return true;
}

void WifiManager::populateStatus(JsonObject& data) {
  data["supported"] = true;
  data["enabled"] = _enabled;
  data["connected"] = isConnected();
  data["connecting"] = _connecting;
  data["ssid"] = getSsid();
  data["savedSsid"] = _savedSsid;
  data["ip"] = getIpString();
  data["mac"] = getMacString();
  data["rssi"] = getRssi();
  data["hostname"] = String(RMC_WIFI_HOSTNAME) + ".local";
  data["port"] = RMC_WIFI_TCP_PORT;
  data["clientConnected"] = hasClient();
  if (_lastError.length() > 0) {
    data["lastError"] = _lastError;
  }
}
