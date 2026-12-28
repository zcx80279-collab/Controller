#pragma once

#include <Arduino.h>
#include "config_manager.h"
#include "image_manager.h"
#include "pomodoro_timer.h"

class DisplayManager {
public:
  bool begin();
  void render(
      const FirmwareDeviceConfig& config,
      const ImageManager* imageMgr = nullptr,
      int activePressedSlot = -1,
      bool showPageIndicator = false);
  void renderMouseMode(
      const FirmwareDeviceConfig& config,
      int16_t cursorX = 180,
      int16_t cursorY = 180,
      const char* actionLabel = "TOUCHPAD");
  void renderTimer(const PomodoroTimer& timer, const ImageManager* imageMgr, uint32_t nowMs);
  void renderCalendarMode(const FirmwareDeviceConfig& config, const ImageManager* imageMgr = nullptr);
  void setPressedSlot(
      const FirmwareDeviceConfig& config,
      const ImageManager* imageMgr,
      int slotIndex);
  bool isReady() const { return _ready; }

private:
  bool _ready = false;
  int _lastPressedSlot = -1;
  static uint16_t blendRgb565(uint16_t bg, uint16_t fg, uint8_t alpha);
};
