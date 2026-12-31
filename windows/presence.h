#pragma once
#include <atomic>
#include <thread>
#include <string>
class Presence {
  std::atomic<bool> active{false};
  std::thread worker;
  std::wstring statusFile;
public:
  explicit Presence(std::wstring path): statusFile(std::move(path)) {}
  ~Presence() { Stop(); }
  void Start();
  void Stop();
};
