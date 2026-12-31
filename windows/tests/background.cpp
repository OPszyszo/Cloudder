#include <Windows.h>
#include <shellapi.h>
#include <iostream>
#include <stdexcept>
#include <vector>

// Exercise the real window procedure without showing a window or notification.
// The test child belongs to an invisible parent; only the shell API is replaced.
BOOL WINAPI RecordTrayOperation(DWORD operation,PNOTIFYICONDATAW data);
#define Shell_NotifyIconW RecordTrayOperation
#include "../main.cpp"
#undef Shell_NotifyIconW

struct TrayOperation { DWORD operation;NOTIFYICONDATAW data; };
std::vector<TrayOperation> operations;
bool acceptTray=true;
BOOL WINAPI RecordTrayOperation(DWORD operation,PNOTIFYICONDATAW data) {
    operations.push_back({operation,*data});
    return operation!=NIM_ADD || acceptTray;
}
void Require(bool ok,const char* description) {
    if(!ok) throw std::runtime_error(description);
}
bool WindowStyleVisible() { return (GetWindowLongPtrW(mainWindow,GWL_STYLE)&WS_VISIBLE)!=0; }
int main() {
    HWND parent=nullptr;
    try {
        auto instance=GetModuleHandleW(nullptr);
        parent=CreateWindowW(L"STATIC",L"Cloudder invisible test parent",WS_OVERLAPPED,0,0,100,100,nullptr,nullptr,instance,nullptr);
        Require(parent!=nullptr,"Create invisible parent");
        WNDCLASSW cls{};cls.lpfnWndProc=WindowProc;cls.hInstance=instance;cls.lpszClassName=L"CloudderBackgroundTest";
        Require(RegisterClassW(&cls)!=0,"Register isolated test window");
        mainWindow=CreateWindowW(cls.lpszClassName,L"Cloudder test",WS_CHILD|WS_VISIBLE,0,0,80,80,parent,nullptr,instance,nullptr);
        Require(mainWindow && WindowStyleVisible() && !IsWindowVisible(mainWindow),"Child stays invisible behind its hidden parent");
        backgroundNotifications=false;
        SendMessageW(mainWindow,WM_CLOSE,0,0);
        Require(IsWindow(mainWindow) && !WindowStyleVisible(),"X keeps the app alive in the tray even when activity notifications are off");
        Require(operations.size()==2 && operations[0].operation==NIM_ADD && operations[1].operation==NIM_MODIFY,"Closing adds the tray icon before notifying");
        Require((operations[1].data.uFlags&NIF_INFO)!=0 && operations[1].data.szInfo[0]!=0,"Request a background notification");
        SendMessageW(mainWindow,WM_APP+1,0,WM_LBUTTONUP);
        Require(WindowStyleVisible() && !tray.hWnd,"Clicking the icon restores the app and removes its hidden-state icon");
        acceptTray=false;SendMessageW(mainWindow,WM_CLOSE,0,0);
        Require(IsWindow(mainWindow) && WindowStyleVisible() && !tray.hWnd,"An unavailable tray cannot leave an unreachable hidden app");
        acceptTray=true;SendMessageW(mainWindow,WM_CLOSE,0,0);
        taskbarCreated=RegisterWindowMessageW(L"CloudderBackgroundTest.TaskbarCreated");
        auto count=operations.size();SendMessageW(mainWindow,taskbarCreated,0,0);
        Require(operations.size()>count && operations.back().operation==NIM_ADD && !WindowStyleVisible(),"Explorer restart restores the hidden app's tray icon");
        SendMessageW(mainWindow,WM_COMMAND,CommandOpen,0);
        Require(WindowStyleVisible(),"Opening Cloudder again restores its existing window");
        SendMessageW(mainWindow,WM_CLOSE,0,0);
        SendMessageW(mainWindow,WM_COMMAND,CommandExit,0);
        Require(!IsWindow(mainWindow) && operations.back().operation==NIM_DELETE,"Exit destroys the app and removes the icon");
        mainWindow=CreateWindowW(cls.lpszClassName,L"Cloudder shutdown test",WS_CHILD,0,0,80,80,parent,nullptr,instance,nullptr);
        Require(mainWindow!=nullptr,"Create session-shutdown test window");
        Require(SendMessageW(mainWindow,WM_QUERYENDSESSION,0,0)==TRUE,"Allow Windows and installer session shutdown");
        SendMessageW(mainWindow,WM_ENDSESSION,FALSE,0);
        Require(IsWindow(mainWindow),"Cancelled session shutdown keeps Cloudder running");
        SendMessageW(mainWindow,WM_ENDSESSION,TRUE,0);
        Require(!IsWindow(mainWindow),"Confirmed system shutdown exits instead of hiding to the tray");
        mainWindow=nullptr;DestroyWindow(parent);
        std::cout<<"Background lifecycle passed: X, tray notification, reopen, Explorer recovery, shell failure and Exit.\n";
        return 0;
    } catch(const std::exception& error) {
        if(mainWindow && IsWindow(mainWindow)) DestroyWindow(mainWindow);
        if(parent) DestroyWindow(parent);
        std::cerr<<error.what()<<"\n";return 1;
    }
}
