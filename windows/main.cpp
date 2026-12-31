#include <Windows.h>
#include <shellapi.h>
#include <shlobj.h>
#include <wrl.h>
#include <filesystem>
#include <fstream>
#include <string>
#include <memory>
#include <winrt/Windows.Data.Xml.Dom.h>
#include <winrt/Windows.UI.Notifications.h>
#include "WebView2.h"
#include "json.hpp"
#include "presence.h"

using Microsoft::WRL::Callback;
using Microsoft::WRL::ComPtr;
using json=nlohmann::json;
const std::wstring origin=L"https://cloudder.vercel.app";
ComPtr<ICoreWebView2Controller> controller;
ComPtr<ICoreWebView2> webview;
std::unique_ptr<Presence> presence;
std::filesystem::path dataFolder;
std::wstring pendingLink;
HWND mainWindow;
bool bridgeReady=false, sharing=true;
bool backgroundNotifications=false;
NOTIFYICONDATAW tray{};
UINT taskbarCreated=0;
enum NativeCommand : UINT {
    CommandHome=0x1000, CommandDownloads=0x1010, CommandSharing=0x1020,
    CommandNotices=0x1030, CommandOpen=0x1040, CommandExit=0x1050
};

void RestoreWindow() {
    Shell_NotifyIconW(NIM_DELETE,&tray);
    tray={};
    if(controller) controller->put_IsVisible(TRUE);
    ShowWindow(mainWindow,SW_RESTORE);
    SetForegroundWindow(mainWindow);
}
bool AddTrayIcon() {
    if(tray.hWnd) Shell_NotifyIconW(NIM_DELETE,&tray);
    tray={sizeof(NOTIFYICONDATAW)};tray.hWnd=mainWindow;tray.uID=1;tray.uFlags=NIF_ICON|NIF_MESSAGE|NIF_TIP;
    tray.uCallbackMessage=WM_APP+1;tray.hIcon=LoadIcon(GetModuleHandle(nullptr),MAKEINTRESOURCE(1));
    wcscpy_s(tray.szTip,L"Cloudder is running in the background");
    if(Shell_NotifyIconW(NIM_ADD,&tray)) return true;
    tray={};return false;
}
void HideToTray() {
    if(!AddTrayIcon()) { RestoreWindow();return; }
    ShowWindow(mainWindow,SW_HIDE);
    if(controller) controller->put_IsVisible(FALSE);
    tray.uFlags=NIF_INFO;
    wcscpy_s(tray.szInfoTitle,L"Cloudder is still running");
    wcscpy_s(tray.szInfo,L"Cloudder is running in the background. Open it from the notification area, or right-click its icon and choose Exit to close it.");
    tray.dwInfoFlags=NIIF_INFO;
    Shell_NotifyIconW(NIM_MODIFY,&tray);
}
bool NotificationsAvailable() {
    PWSTR programs=nullptr;
    if(FAILED(SHGetKnownFolderPath(FOLDERID_Programs,0,nullptr,&programs))) return false;
    const bool exists=std::filesystem::exists(std::filesystem::path(programs)/L"Cloudder.lnk");
    CoTaskMemFree(programs);
    return exists;
}
bool NativeNotification(const std::string& id, bool test=false) {
    if(!backgroundNotifications || !NotificationsAvailable() || id.size()!=36) return false;
    for(char c:id) if(!isxdigit(static_cast<unsigned char>(c)) && c!='-') return false;
    const char* stage="XML";
    try {
        winrt::Windows::Data::Xml::Dom::XmlDocument xml;
        xml.LoadXml(test ? LR"(<toast activationType="protocol" launch="cloudder://open/notifications"><visual><binding template="ToastGeneric"><text>Cloudder notification test</text><text>Native Windows notifications are available.</text></binding></visual></toast>)" : LR"(<toast activationType="protocol" launch="cloudder://open/notifications"><visual><binding template="ToastGeneric"><text>Cloudder</text><text>You have new activity. Open Cloudder to view it.</text></binding></visual></toast>)");
        winrt::Windows::UI::Notifications::ToastNotification notification(xml);
        notification.Tag(winrt::to_hstring(id.substr(0,16)));
        stage="CreateToastNotifier";
        auto notifier=winrt::Windows::UI::Notifications::ToastNotificationManager::CreateToastNotifier(L"app.cloudder.windows");
        stage="Show";
        notifier.Show(notification);
        std::filesystem::remove(dataFolder/L"notification-status.txt");
        return true;
    } catch(const winrt::hresult_error& error) {
        std::ofstream(dataFolder/L"notification-status.txt")<<"Windows notification error at "<<stage<<": "<<std::hex<<static_cast<uint32_t>(error.code().value);
    }
    return false;
}

std::string Utf8(const std::wstring& value) {
    int size=WideCharToMultiByte(CP_UTF8,0,value.data(),static_cast<int>(value.size()),nullptr,0,nullptr,nullptr);
    std::string result(size,0);
    WideCharToMultiByte(CP_UTF8,0,value.data(),static_cast<int>(value.size()),result.data(),size,nullptr,nullptr);
    return result;
}
std::wstring Wide(const std::string& value) {
    int size=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,value.data(),static_cast<int>(value.size()),nullptr,0);
    std::wstring result(size,0);
    MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,value.data(),static_cast<int>(value.size()),result.data(),size);
    return result;
}
bool Trusted(const std::wstring& url) {
    return url==origin || url.starts_with(origin+L"/");
}
void External(const std::wstring& url) {
    if(url.starts_with(L"https://")) ShellExecuteW(nullptr,L"open",url.c_str(),nullptr,nullptr,SW_SHOWNORMAL);
}
bool CallbackUrl(const std::wstring& url) {
    if(url==L"cloudder://open/notifications") return true;
    return url.size()<8192 && (url.starts_with(L"cloudder://auth/home?") || url.starts_with(L"cloudder://auth/reset-password?") || url.starts_with(L"cloudder://auth/settings/account?"))
        && (url.find(L"code=")!=std::wstring::npos || url.find(L"error_description=")!=std::wstring::npos);
}
void DeliverLink(const std::wstring& url) {
    if(!CallbackUrl(url)) return;
    RestoreWindow();
    if(!bridgeReady || !webview) { pendingLink=url; return; }
    const std::string script="window.dispatchEvent(new CustomEvent('cloudder-auth',{detail:"+json(Utf8(url)).dump()+"}))";
    webview->ExecuteScript(Wide(script).c_str(),nullptr);
}
void Resize() {
    if(controller) { RECT bounds; GetClientRect(mainWindow,&bounds); controller->put_Bounds(bounds); }
}
void RegisterProtocol() {
    wchar_t executable[32768]{};
    GetModuleFileNameW(nullptr,executable,32768);
    HKEY key;
    if(RegCreateKeyExW(HKEY_CURRENT_USER,L"Software\\Classes\\cloudder",0,nullptr,0,KEY_WRITE,nullptr,&key,nullptr)!=ERROR_SUCCESS) return;
    std::wstring label=L"URL:Cloudder sign-in";
    RegSetValueExW(key,nullptr,0,REG_SZ,reinterpret_cast<const BYTE*>(label.c_str()),static_cast<DWORD>((label.size()+1)*sizeof(wchar_t)));
    RegSetValueExW(key,L"URL Protocol",0,REG_SZ,reinterpret_cast<const BYTE*>(L""),sizeof(wchar_t));
    HKEY command;
    if(RegCreateKeyExW(key,L"shell\\open\\command",0,nullptr,0,KEY_WRITE,nullptr,&command,nullptr)==ERROR_SUCCESS) {
        std::wstring value=L"\""+std::wstring(executable)+L"\" \"%1\"";
        RegSetValueExW(command,nullptr,0,REG_SZ,reinterpret_cast<const BYTE*>(value.c_str()),static_cast<DWORD>((value.size()+1)*sizeof(wchar_t)));
        RegCloseKey(command);
    }
    RegCloseKey(key);
}
void InitializeWebView() {
    auto result=CreateCoreWebView2EnvironmentWithOptions(nullptr,(dataFolder/L"WebView2").c_str(),nullptr,
        Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>([](HRESULT error,ICoreWebView2Environment* environment)->HRESULT {
            if(FAILED(error)||!environment) {
                if(MessageBoxW(mainWindow,L"Cloudder needs Microsoft Edge WebView2 Runtime. Open Microsoft's download page?",L"Cloudder",MB_YESNO|MB_ICONINFORMATION)==IDYES)
                    External(L"https://developer.microsoft.com/microsoft-edge/webview2/#download-section");
                DestroyWindow(mainWindow); return S_OK;
            }
            environment->CreateCoreWebView2Controller(mainWindow,
              Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>([](HRESULT error,ICoreWebView2Controller* created)->HRESULT {
                if(FAILED(error)||!created) { MessageBoxW(mainWindow,L"Unable to open Cloudder. Please try again.",L"Cloudder",MB_OK); DestroyWindow(mainWindow); return S_OK; }
                controller=created;
                controller->get_CoreWebView2(&webview);
                ComPtr<ICoreWebView2Settings> settings;
                webview->get_Settings(&settings);
                settings->put_AreDevToolsEnabled(FALSE);
                settings->put_AreDefaultContextMenusEnabled(FALSE);
                settings->put_IsStatusBarEnabled(FALSE);
                settings->put_IsWebMessageEnabled(TRUE);
                EventRegistrationToken token;
                webview->add_PermissionRequested(Callback<ICoreWebView2PermissionRequestedEventHandler>([](ICoreWebView2*,ICoreWebView2PermissionRequestedEventArgs* args)->HRESULT {
                    args->put_State(COREWEBVIEW2_PERMISSION_STATE_DENY); return S_OK;
                }).Get(),&token);
                webview->add_NewWindowRequested(Callback<ICoreWebView2NewWindowRequestedEventHandler>([](ICoreWebView2*,ICoreWebView2NewWindowRequestedEventArgs* args)->HRESULT {
                    args->put_Handled(TRUE); LPWSTR url=nullptr; args->get_Uri(&url);
                    if(url) { External(url); CoTaskMemFree(url); } return S_OK;
                }).Get(),&token);
                webview->add_NavigationStarting(Callback<ICoreWebView2NavigationStartingEventHandler>([](ICoreWebView2*,ICoreWebView2NavigationStartingEventArgs* args)->HRESULT {
                    LPWSTR raw=nullptr; args->get_Uri(&raw);
                    std::wstring url=raw?raw:L""; CoTaskMemFree(raw);
                    if(!Trusted(url) && url!=L"about:blank") { args->put_Cancel(TRUE); External(url); }
                    else bridgeReady=false;
                    return S_OK;
                }).Get(),&token);
                webview->add_WebMessageReceived(Callback<ICoreWebView2WebMessageReceivedEventHandler>([](ICoreWebView2*,ICoreWebView2WebMessageReceivedEventArgs* args)->HRESULT {
                    LPWSTR source=nullptr; args->get_Source(&source);
                    bool valid=source&&Trusted(source); CoTaskMemFree(source);
                    if(!valid) return S_OK;
                    LPWSTR raw=nullptr; args->TryGetWebMessageAsString(&raw);
                    if(!raw) return S_OK;
                    std::string text=Utf8(raw); CoTaskMemFree(raw);
                    if(text.size()>16384) return S_OK;
                    auto data=json::parse(text,nullptr,false);
                    if(!data.is_object() || !data.contains("type") || !data["type"].is_string()) return S_OK;
                    if(data.value("type","")=="ready") {
                        bridgeReady=true;
                        if(!pendingLink.empty()) { auto link=pendingLink; pendingLink.clear(); DeliverLink(link); }
                    } else if(data.value("type","")=="notifications" && data.contains("enabled") && data["enabled"].is_boolean()) {
                        backgroundNotifications=data["enabled"].get<bool>() && NotificationsAvailable();
                    } else if(data.value("type","")=="notify" && data.contains("id") && data["id"].is_string()) {
                        NativeNotification(data["id"].get<std::string>());
                    } else if(data.value("type","")=="sign-in" && data.contains("url") && data["url"].is_string()) {
                        std::wstring url=Wide(data["url"].get<std::string>());
                        const bool signIn=url.starts_with(L"https://tcvvmrrxsmrsludqyfhj.supabase.co/auth/v1/authorize?") &&
                           url.find(L"redirect_to=cloudder%3A%2F%2Fauth%2Fhome")!=std::wstring::npos &&
                           (url.find(L"provider=google")!=std::wstring::npos || url.find(L"provider=discord")!=std::wstring::npos);
                        const bool linking=url.starts_with(L"https://accounts.google.com/o/oauth2/v2/auth?") ||
                           url.starts_with(L"https://accounts.google.com/o/oauth2/auth?") ||
                           url.starts_with(L"https://discord.com/oauth2/authorize?") ||
                           url.starts_with(L"https://discord.com/api/oauth2/authorize?");
                        if(url.size()<16384 && (signIn || linking)) {
                            RegisterProtocol(); External(url);
                        }
                    }
                    return S_OK;
                }).Get(),&token);
                std::wstring bridgeScript=LR"JS(
                  if(location.origin==='https://cloudder.vercel.app' && window===window.top) {
                    Object.defineProperty(window,'cloudderDesktop',{value:Object.freeze({platform:'windows',version:'1.1.4',
                      openSignIn:async url=>chrome.webview.postMessage(JSON.stringify({type:'sign-in',url})),
                      notificationsAvailable:__NOTIFICATIONS_AVAILABLE__,
                      setNotificationsEnabled:async enabled=>chrome.webview.postMessage(JSON.stringify({type:'notifications',enabled:!!enabled})),
                      showNotification:async id=>chrome.webview.postMessage(JSON.stringify({type:'notify',id})),
                      onAuthLink:callback=>{const receive=e=>callback(e.detail);window.addEventListener('cloudder-auth',receive);chrome.webview.postMessage(JSON.stringify({type:'ready'}));return()=>window.removeEventListener('cloudder-auth',receive)}
                    }),writable:false,configurable:false});
                  }
                )JS";
                const auto marker=bridgeScript.find(L"__NOTIFICATIONS_AVAILABLE__");
                bridgeScript.replace(marker,wcslen(L"__NOTIFICATIONS_AVAILABLE__"),NotificationsAvailable()?L"true":L"false");
                webview->AddScriptToExecuteOnDocumentCreated(bridgeScript.c_str(),nullptr);
                webview->add_NavigationCompleted(Callback<ICoreWebView2NavigationCompletedEventHandler>([](ICoreWebView2* view,ICoreWebView2NavigationCompletedEventArgs* args)->HRESULT {
                    BOOL success=TRUE; args->get_IsSuccess(&success);
                    if(!success) {
                        COREWEBVIEW2_WEB_ERROR_STATUS status; args->get_WebErrorStatus(&status);
                        if(status!=COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED)
                          view->NavigateToString(L"<!doctype html><html lang='en'><meta charset='utf-8'><title>Cloudder</title><style>body{font:16px/1.6 system-ui;display:grid;place-content:center;min-height:90vh;text-align:center;background:#f7f9fc;color:#151e30}a{color:#2868da}</style><h1>Cloudder</h1><p>We couldn't connect. Check your internet connection.</p><a href='https://cloudder.vercel.app/home'>Try again</a></html>");
                    }
                    return S_OK;
                }).Get(),&token);
                Resize(); webview->Navigate((origin+L"/home").c_str());
                return S_OK;
            }).Get());
            return S_OK;
        }).Get());
    if(FAILED(result)) { MessageBoxW(mainWindow,L"Microsoft Edge WebView2 Runtime is required to open Cloudder.",L"Cloudder",MB_OK); DestroyWindow(mainWindow); }
}
LRESULT CALLBACK WindowProc(HWND hwnd,UINT message,WPARAM wParam,LPARAM lParam) {
    if(taskbarCreated && message==taskbarCreated && !IsWindowVisible(hwnd)) {
        if(!AddTrayIcon()) RestoreWindow();
        return 0;
    }
    switch(message) {
    case WM_QUERYENDSESSION: return TRUE;
    case WM_ENDSESSION:
        if(wParam) DestroyWindow(hwnd);
        return 0;
    case WM_CLOSE:
        HideToTray();return 0;
    case WM_APP+1:
        if(lParam==WM_LBUTTONUP || lParam==WM_LBUTTONDBLCLK || lParam==NIN_BALLOONUSERCLICK) RestoreWindow();
        else if(lParam==WM_RBUTTONUP) {
            HMENU popup=CreatePopupMenu();
            AppendMenuW(popup,MF_STRING,CommandOpen,L"Open Cloudder");
            AppendMenuW(popup,MF_STRING|(sharing?MF_CHECKED:0),CommandSharing,L"Share activity on Discord");
            AppendMenuW(popup,MF_STRING,CommandExit,L"Exit");
            POINT point;GetCursorPos(&point);SetForegroundWindow(hwnd);TrackPopupMenu(popup,TPM_RIGHTBUTTON,point.x,point.y,0,hwnd,nullptr);DestroyMenu(popup);
        }
        return 0;
    case WM_SIZE: Resize(); return 0;
    case WM_GETMINMAXINFO: reinterpret_cast<MINMAXINFO*>(lParam)->ptMinTrackSize={360,620}; return 0;
    case WM_DPICHANGED: {
        RECT* size=reinterpret_cast<RECT*>(lParam); SetWindowPos(hwnd,nullptr,size->left,size->top,size->right-size->left,size->bottom-size->top,SWP_NOZORDER|SWP_NOACTIVATE); return 0;
    }
    case WM_SYSCOMMAND: {
        const auto command=static_cast<UINT>(wParam)&0xFFF0;
        if(command>=CommandHome && command<=CommandExit) {
            SendMessageW(hwnd,WM_COMMAND,command,0);return 0;
        }
        break;
    }
    case WM_COMMAND:
        if(LOWORD(wParam)==CommandOpen) RestoreWindow();
        if(LOWORD(wParam)==CommandExit) { backgroundNotifications=false;DestroyWindow(hwnd);return 0; }
        if(LOWORD(wParam)==CommandNotices) {
            HRSRC resource=FindResource(nullptr,MAKEINTRESOURCE(101),RT_RCDATA);
            if(resource) { auto loaded=LoadResource(nullptr,resource); auto bytes=static_cast<const char*>(LockResource(loaded));
                auto text=Wide(std::string(bytes,SizeofResource(nullptr,resource)));
                MessageBoxW(hwnd,text.c_str(),L"Cloudder · Third-party notices",MB_OK);
            }
        }
        if(LOWORD(wParam)==CommandHome && webview) webview->Navigate((origin+L"/home").c_str());
        if(LOWORD(wParam)==CommandDownloads) External(origin+L"/download");
        if(LOWORD(wParam)==CommandSharing) {
            sharing=!sharing;
            if(sharing) { std::filesystem::remove(dataFolder/L"presence-off"); presence->Start(); }
            else { std::ofstream(dataFolder/L"presence-off")<<"off"; presence->Stop(); }
            CheckMenuItem(GetSystemMenu(hwnd,FALSE),CommandSharing,MF_BYCOMMAND|(sharing?MF_CHECKED:MF_UNCHECKED));
        }
        return 0;
    case WM_COPYDATA: {
        auto data=reinterpret_cast<COPYDATASTRUCT*>(lParam);
        if(data->dwData==1 && data->cbData>=sizeof(wchar_t) && data->cbData<=16384 && data->cbData%sizeof(wchar_t)==0) {
            auto text=static_cast<const wchar_t*>(data->lpData);
            size_t count=data->cbData/sizeof(wchar_t);
            if(text[count-1]==0) DeliverLink(std::wstring(text,count-1));
        }
        return TRUE;
    }
    case WM_DESTROY:
        Shell_NotifyIconW(NIM_DELETE,&tray);
        if(presence) presence->Stop();
        if(controller) controller->Close();
        PostQuitMessage(0); return 0;
    }
    return DefWindowProc(hwnd,message,wParam,lParam);
}
int WINAPI wWinMain(HINSTANCE instance,HINSTANCE,PWSTR,int show) {
    winrt::init_apartment(winrt::apartment_type::single_threaded);
    SetCurrentProcessExplicitAppUserModelID(L"app.cloudder.windows");
    int argc=0; auto args=CommandLineToArgvW(GetCommandLineW(),&argc);
    bool notificationTest=false;
    for(int i=1;i<argc;++i) if(std::wstring(args[i])==L"--test-notification") notificationTest=true;
    for(int i=1;i<argc;++i) if(CallbackUrl(args[i])) pendingLink=args[i];
    LocalFree(args);
    HANDLE mutex=CreateMutexW(nullptr,FALSE,L"Local\\Cloudder.Desktop.1");
    if(GetLastError()==ERROR_ALREADY_EXISTS) {
        HWND existing=FindWindowW(L"CloudderDesktop",nullptr);
        if(existing) {
            if(!pendingLink.empty()) { COPYDATASTRUCT data{1,static_cast<DWORD>((pendingLink.size()+1)*sizeof(wchar_t)),pendingLink.data()}; DWORD_PTR response; SendMessageTimeoutW(existing,WM_COPYDATA,0,reinterpret_cast<LPARAM>(&data),SMTO_ABORTIFHUNG,3000,&response); }
            SendMessageW(existing,WM_COMMAND,CommandOpen,0);
        }
        CloseHandle(mutex); CoUninitialize(); return 0;
    }
    PWSTR local=nullptr; SHGetKnownFolderPath(FOLDERID_LocalAppData,0,nullptr,&local);
    if(!local) { CloseHandle(mutex); CoUninitialize(); return 1; }
    dataFolder=std::filesystem::path(local)/L"Cloudder"; CoTaskMemFree(local);
    std::filesystem::create_directories(dataFolder);
    if(notificationTest) {
        backgroundNotifications=true;
        bool sent=NativeNotification("00000000-0000-4000-8000-000000000001",true);
        CloseHandle(mutex);CoUninitialize();return sent?0:2;
    }
    presence=std::make_unique<Presence>((dataFolder/L"discord-status.txt").wstring());
    sharing=!std::filesystem::exists(dataFolder/L"presence-off");
    taskbarCreated=RegisterWindowMessageW(L"TaskbarCreated");
    WNDCLASSW cls{}; cls.lpfnWndProc=WindowProc; cls.hInstance=instance; cls.lpszClassName=L"CloudderDesktop";
    cls.hIcon=LoadIcon(instance,MAKEINTRESOURCE(1)); cls.hCursor=LoadCursor(nullptr,IDC_ARROW); cls.hbrBackground=reinterpret_cast<HBRUSH>(COLOR_WINDOW+1);
    RegisterClassW(&cls);
    mainWindow=CreateWindowW(cls.lpszClassName,L"Cloudder",WS_OVERLAPPEDWINDOW,CW_USEDEFAULT,CW_USEDEFAULT,1180,850,nullptr,nullptr,instance,nullptr);
    HMENU systemMenu=GetSystemMenu(mainWindow,FALSE);
    AppendMenuW(systemMenu,MF_SEPARATOR,0,nullptr);
    AppendMenuW(systemMenu,MF_STRING,CommandHome,L"Cloudder home");
    AppendMenuW(systemMenu,MF_STRING,CommandDownloads,L"Downloads");
    AppendMenuW(systemMenu,MF_STRING|(sharing?MF_CHECKED:0),CommandSharing,L"Share activity on Discord");
    AppendMenuW(systemMenu,MF_STRING,CommandNotices,L"Third-party notices");
    AppendMenuW(systemMenu,MF_STRING,CommandExit,L"Exit Cloudder");
    ShowWindow(mainWindow,show); UpdateWindow(mainWindow); InitializeWebView();
    if(sharing) presence->Start();
    MSG message{};
    while(GetMessageW(&message,nullptr,0,0)>0) { TranslateMessage(&message); DispatchMessageW(&message); }
    presence.reset(); controller.Reset(); webview.Reset(); CloseHandle(mutex); CoUninitialize(); return 0;
}
