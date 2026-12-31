#include <Windows.h>
#include <chrono>
#include <filesystem>
#include <iostream>
#include <stdexcept>
#include <vector>
#include "../presence.h"
#include "json.hpp"

using json = nlohmann::json;
void Require(bool ok, const char* description) {
    if(!ok) throw std::runtime_error(description);
}
std::uint64_t Now() {
    return std::chrono::duration_cast<std::chrono::seconds>(
        std::chrono::system_clock::now().time_since_epoch()).count();
}
struct Pipe {
    HANDLE handle;
    explicit Pipe(const std::wstring& name) {
        handle=CreateNamedPipeW(name.c_str(),PIPE_ACCESS_DUPLEX|FILE_FLAG_OVERLAPPED,
            PIPE_TYPE_BYTE|PIPE_READMODE_BYTE|PIPE_WAIT,1,65536,65536,0,nullptr);
        Require(handle!=INVALID_HANDLE_VALUE,"Create isolated Discord test pipe");
    }
    ~Pipe() { CloseHandle(handle); }
    void Connect() {
        OVERLAPPED operation{};operation.hEvent=CreateEventW(nullptr,TRUE,FALSE,nullptr);
        BOOL ok=ConnectNamedPipe(handle,&operation);
        if(!ok && GetLastError()==ERROR_PIPE_CONNECTED) ok=TRUE;
        else if(!ok && GetLastError()==ERROR_IO_PENDING) {
            if(WaitForSingleObject(operation.hEvent,5000)!=WAIT_OBJECT_0) CancelIoEx(handle,&operation);
            DWORD count;ok=GetOverlappedResult(handle,&operation,&count,TRUE);
        }
        CloseHandle(operation.hEvent);Require(ok,"Connect to Presence worker");
    }
    void Transfer(void* bytes,DWORD size,bool writing) {
        DWORD offset=0;
        while(offset<size) {
            OVERLAPPED operation{};operation.hEvent=CreateEventW(nullptr,TRUE,FALSE,nullptr);
            DWORD count=0;auto position=static_cast<char*>(bytes)+offset;
            BOOL ok=writing ? WriteFile(handle,position,size-offset,&count,&operation)
                            : ReadFile(handle,position,size-offset,&count,&operation);
            if(!ok && GetLastError()==ERROR_IO_PENDING) {
                if(WaitForSingleObject(operation.hEvent,5000)!=WAIT_OBJECT_0) CancelIoEx(handle,&operation);
                ok=GetOverlappedResult(handle,&operation,&count,TRUE);
            }
            CloseHandle(operation.hEvent);Require(ok && count,"Read/write Discord IPC frame");offset+=count;
        }
    }
    json Receive(std::uint32_t opcode) {
        std::uint32_t header[2]{};Transfer(header,sizeof(header),false);
        Require(header[0]==opcode && header[1]<65536,"Expected bounded IPC frame");
        std::vector<char> bytes(header[1]);Transfer(bytes.data(),header[1],false);
        return json::parse(bytes.begin(),bytes.end());
    }
    json Ready() {
        std::string text=R"({"evt":"READY"})";
        std::uint32_t header[2]{1,static_cast<std::uint32_t>(text.size())};
        Transfer(header,sizeof(header),true);Transfer(text.data(),header[1],true);
        auto message=Receive(1);
        Require(message.at("cmd")=="SET_ACTIVITY","Publish activity after Discord READY");
        auto activity=message.at("args").at("activity");
        Require(activity.at("type")==3,"Keep Watching activity");
        Require(activity.at("buttons")[0].at("url")=="https://cloudder.vercel.app/download","Keep download button");
        return activity;
    }
};
std::uint64_t Session(Presence& presence,const std::wstring& pipePrefix,bool repeat=false) {
    Pipe pipe(pipePrefix+L"0");presence.Start();pipe.Connect();
    Require(pipe.Receive(0).at("client_id")=="1588186640793477283","Keep Discord application ID");
    auto first=pipe.Ready();
    if(repeat) {
        Sleep(1100);
        Require(pipe.Ready().at("timestamps")==first.at("timestamps"),"READY update must preserve session start");
    }
    presence.Stop();
    Require(pipe.Receive(1).at("args").at("activity").is_null(),"Clear presence when sharing stops");
    return first.at("timestamps").at("start").get<std::uint64_t>();
}
int main() {
    auto path=std::filesystem::temp_directory_path()/(L"cloudder-presence-test-"+std::to_wstring(GetCurrentProcessId())+L".txt");
    try {
        const std::wstring prefix=LR"(\\.\pipe\cloudder-presence-test-)"+std::to_wstring(GetCurrentProcessId())+L"-";
        auto before=Now();Presence app(path.wstring(),prefix);auto after=Now();
        Sleep(1100);auto started=Session(app,prefix,true);
        Require(started>=before && started<=after,"Elapsed time must start at app creation, not a fixed date or connection time");
        Sleep(1100);
        Require(Session(app,prefix)==started,"Toggling sharing must preserve the app session start");
        Sleep(1100);Presence restarted(path.wstring(),prefix);
        Require(Session(restarted,prefix)>started,"A new app session must get a fresh timestamp");
        std::filesystem::remove(path);
        std::cout<<"Presence IPC passed: fresh session clock, stable updates/toggles, new launch reset and shutdown clearing.\n";
        return 0;
    } catch(const std::exception& error) {
        std::filesystem::remove(path);std::cerr<<error.what()<<"\n";return 1;
    }
}
