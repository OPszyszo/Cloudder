#include "presence.h"
#include <Windows.h>
#include <fstream>
#include <chrono>
#include <cstdint>
#include <vector>
#include "json.hpp"
#ifdef CLOUDDER_SOCIAL_SDK
#define DISCORDPP_IMPLEMENTATION
#include "discordpp.h"
#include <iostream>

void UpdatePresence(discordpp::Client* client, std::uint64_t startedAt)
{
    discordpp::Activity activity;
    activity.SetType(discordpp::ActivityTypes::Watching);
    discordpp::ActivityTimestamps timestamps;
    timestamps.SetStart(startedAt);
    activity.SetTimestamps(timestamps);
    discordpp::ActivityButton button1;
    button1.SetLabel("Download APP");
    button1.SetUrl("https://cloudder.vercel.app/download");
    activity.AddButton(button1);
    client->UpdateRichPresence(activity, [](discordpp::ClientResult result) {
        if (!result.Successful()) std::cerr << "Failed to update Rich Presence\n";
    });
}
#endif

using json = nlohmann::json;
static void Status(const std::wstring& path, const char* text) {
    std::ofstream stream(path, std::ios::trunc);
    stream << text;
}

// Discord's local IPC transport needs no OAuth token or account credentials.
static bool Transfer(HANDLE pipe, void* data, DWORD size, bool write, const std::atomic<bool>& active) {
    DWORD offset = 0;
    while (offset < size && active) {
        OVERLAPPED ov{};
        ov.hEvent = CreateEvent(nullptr, TRUE, FALSE, nullptr);
        DWORD done = 0;
        BOOL ok = write ? WriteFile(pipe, static_cast<char*>(data) + offset, size-offset, &done, &ov)
                        : ReadFile(pipe, static_cast<char*>(data) + offset, size-offset, &done, &ov);
        if (!ok && GetLastError() == ERROR_IO_PENDING) {
            unsigned attempts = 0;
            while (active && WaitForSingleObject(ov.hEvent, 100) == WAIT_TIMEOUT && ++attempts < (write ? 5u : 60u)) {}
            if (!HasOverlappedIoCompleted(&ov)) CancelIoEx(pipe, &ov);
            ok = GetOverlappedResult(pipe, &ov, &done, TRUE);
        }
        CloseHandle(ov.hEvent);
        if (!ok || !done) return false;
        offset += done;
    }
    return offset == size;
}
static bool Send(HANDLE pipe, uint32_t op, const json& message, const std::atomic<bool>& active) {
    const std::string text = message.dump();
    uint32_t header[2]{op,static_cast<uint32_t>(text.size())};
    return Transfer(pipe, header, sizeof(header), true, active)
        && Transfer(pipe, const_cast<char*>(text.data()), static_cast<DWORD>(text.size()), true, active);
}
static json Activity(std::uint64_t startedAt) {
    return {{"type",3},{"timestamps",{{"start",startedAt}}},
        {"buttons",json::array({{{"label","Download APP"},{"url","https://cloudder.vercel.app/download"}}})},
        {"instance",false}};
}
void Presence::Start() {
    if (active.exchange(true)) return;
    worker = std::thread([this] {
#ifdef CLOUDDER_SOCIAL_SDK
        discordpp::Client client;
        client.SetApplicationId(1588186640793477283ULL);
        auto next = std::chrono::steady_clock::now();
        while(active) {
            discordpp::RunCallbacks();
            if (std::chrono::steady_clock::now() >= next) {
                UpdatePresence(&client, startedAt);
                next=std::chrono::steady_clock::now()+std::chrono::seconds(30);
            }
            Sleep(16);
        }
#else
        while (active) {
            HANDLE pipe = INVALID_HANDLE_VALUE;
            for (unsigned i=0; active && i<10; ++i) {
                std::wstring name = pipePrefix + std::to_wstring(i);
                pipe=CreateFileW(name.c_str(),GENERIC_READ|GENERIC_WRITE,0,nullptr,OPEN_EXISTING,FILE_FLAG_OVERLAPPED,nullptr);
                if(pipe != INVALID_HANDLE_VALUE) break;
            }
            if(pipe != INVALID_HANDLE_VALUE) {
                bool ok = Send(pipe,0,{{"v",1},{"client_id","1588186640793477283"}},active);
                while (active && ok) {
                    DWORD available = 0;
                    if (!PeekNamedPipe(pipe,nullptr,0,nullptr,&available,nullptr)) break;
                    if (available<8) { Sleep(100); continue; }
                    uint32_t header[2]{};
                    if (!Transfer(pipe,header,sizeof(header),false,active) || header[1]>1024*1024) break;
                    std::vector<char> body(header[1]);
                    if(!Transfer(pipe,body.data(),header[1],false,active)) break;
                    auto message=json::parse(body.begin(),body.end(),nullptr,false);
                    if(message.is_discarded()) break;
                    if(header[0]==2) break;
                    if(header[0]==3) { ok=Send(pipe,4,message,active); continue; }
                    if(header[0]!=1) continue;
                    if(message.value("evt",json())=="READY") {
                        ok=Send(pipe,1,{{"cmd","SET_ACTIVITY"},{"args",{{"pid",GetCurrentProcessId()},{"activity",Activity(startedAt)}}},{"nonce","cloudder-presence"}},active);
                    } else if(message.value("nonce",json())=="cloudder-presence") {
                        if(message.value("evt",json())=="ERROR") { Status(statusFile,"Discord rejected the activity"); break; }
                        Status(statusFile,"Discord Rich Presence is active");
                    }
                }
                // Clear on shutdown before closing the local connection.
                const std::atomic<bool> clearing{true};
                Send(pipe,1,{{"cmd","SET_ACTIVITY"},{"args",{{"pid",GetCurrentProcessId()},{"activity",nullptr}}},{"nonce","cloudder-clear"}},clearing);
                CloseHandle(pipe);
            }
            if(active) Status(statusFile,"Waiting for Discord");
            for(unsigned i=0;active && i<150;++i) Sleep(100);
        }
#endif
        Status(statusFile,"Discord Rich Presence is off");
    });
}
void Presence::Stop() {
    active=false;
    if(worker.joinable()) worker.join();
}
