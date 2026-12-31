#pragma once
#include <atomic>
#include <thread>
#include <string>
#include <chrono>
#include <cstdint>
class Presence {
  std::atomic<bool> active{false};
  std::thread worker;
  std::wstring statusFile;
  const std::wstring pipePrefix;
  const std::uint64_t startedAt = static_cast<std::uint64_t>(
    std::chrono::duration_cast<std::chrono::seconds>(
      std::chrono::system_clock::now().time_since_epoch()).count());
public:
  explicit Presence(std::wstring path, std::wstring prefix = LR"(\\.\pipe\discord-ipc-)")
    : statusFile(std::move(path)), pipePrefix(std::move(prefix)) {}
  ~Presence() { Stop(); }
  void Start();
  void Stop();
};
