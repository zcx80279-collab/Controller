#pragma once

#include <stdint.h>

/** Countdown timer (no break cycles). Mirrors src/shared/timer.ts. No Arduino dependency. */
enum class TimerState : uint8_t { IDLE = 0, RUNNING, PAUSED, DONE };

class PomodoroTimer {
public:
  static constexpr int DEFAULT_MINUTES = 5;
  static constexpr int MIN_MINUTES = 1;
  static constexpr int MAX_MINUTES = 99;

  TimerState state() const { return _state; }
  int minutes() const { return _minutes; }
  uint32_t durationMs() const { return static_cast<uint32_t>(_minutes) * 60000UL; }

  /** Change the set time; ignored while counting or paused. */
  bool adjust(int deltaMinutes) {
    if (_state == TimerState::DONE) _state = TimerState::IDLE;
    if (_state != TimerState::IDLE) return false;
    int next = _minutes + deltaMinutes;
    if (next < MIN_MINUTES) next = MIN_MINUTES;
    if (next > MAX_MINUTES) next = MAX_MINUTES;
    const bool changed = next != _minutes;
    _minutes = next;
    return changed;
  }

  /** IDLE -> start, RUNNING -> pause, PAUSED -> resume, DONE -> back to setup. */
  void tap(uint32_t now) {
    switch (_state) {
      case TimerState::IDLE:
        _elapsedMs = 0;
        _startedAtMs = now;
        _state = TimerState::RUNNING;
        break;
      case TimerState::RUNNING:
        _elapsedMs += now - _startedAtMs;
        _state = TimerState::PAUSED;
        break;
      case TimerState::PAUSED:
        _startedAtMs = now;
        _state = TimerState::RUNNING;
        break;
      case TimerState::DONE:
        _state = TimerState::IDLE;
        break;
    }
  }

  void reset() { _state = TimerState::IDLE; }

  uint32_t remainingMs(uint32_t now) const {
    if (_state == TimerState::IDLE) return durationMs();
    if (_state == TimerState::DONE) return 0;
    uint32_t elapsed = _elapsedMs;
    if (_state == TimerState::RUNNING) elapsed += now - _startedAtMs;  // safe across millis() wrap
    return elapsed >= durationMs() ? 0 : durationMs() - elapsed;
  }

  /** Returns true exactly once, when a running countdown reaches zero. */
  bool update(uint32_t now) {
    if (_state != TimerState::RUNNING || remainingMs(now) > 0) return false;
    _state = TimerState::DONE;
    return true;
  }

private:
  TimerState _state = TimerState::IDLE;
  int _minutes = DEFAULT_MINUTES;
  uint32_t _startedAtMs = 0;
  uint32_t _elapsedMs = 0;
};
