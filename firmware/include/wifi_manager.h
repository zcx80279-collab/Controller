#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>
#include <WiFi.h>

#define RMC_WIFI_TCP_PORT 36360
#define RMC_WIFI_HOSTNAME "roundmacro"

class WifiManager {
public:
  void begin();
  void update();

  bool hasClient();
  WiFiClient* getClient();
  void dropClient();

  bool isConnected() const;
  bool isConnecting() const { return _connecting; }
  String getSsid() const;
  String getSavedSsid() const { return _savedSsid; }
  String getIpString() const;
  String getMacString() const;
  int32_t getRssi() const;
  uint16_t getPort() const { return RMC_WIFI_TCP_PORT; }
  const String& getLastError() const { return _lastError; }

  bool connectAndSave(const String& ssid, const String& password, bool autoConnect, String& outError);
  bool disconnectAndClear(bool clearSaved);
  bool scanNetworks(JsonArray& outNetworks, String& outError);
  void populateStatus(JsonObject& data);

private:
  WiFiServer _server{RMC_WIFI_TCP_PORT};
  WiFiClient _client;

  String _savedSsid;
  String _savedPassword;
  bool _autoConnect = true;
  bool _enabled = false;
  bool _connecting = false;
  bool _serverStarted = false;
  bool _mdnsStarted = false;
  unsigned long _connectStartedMs = 0;
  String _lastError;

  bool loadConfig();
  bool saveConfig(const String& ssid, const String& password, bool autoConnect);
  void startServicesIfConnected();
  void stopNetworkServices();
};
