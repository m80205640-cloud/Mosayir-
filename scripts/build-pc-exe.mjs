import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import zlib from 'zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const HTML_PATH = path.resolve(ROOT_DIR, 'public/downloads/mosayir-alghiyabat.html');
const ICON_PNG_PATH = path.resolve(ROOT_DIR, 'public/pwa-512x512.png');
const OUT_EXE_PATH = path.resolve(ROOT_DIR, 'public/downloads/mosayir-alghiyabat.exe');
const OUT_ZIP_PATH = path.resolve(ROOT_DIR, 'public/downloads/mosayir-pc-app.zip');
const TMP_DIR = path.join(os.tmpdir(), 'mosayir_pc_exe_build');

const APP_MANIFEST = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <assemblyIdentity version="2.2.0.0" processorArchitecture="X86" name="Mosayir.Alghiyabat.Desktop" type="win32"/>
  <description>Mosayir Alghiyabat Desktop App</description>
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3">
    <security>
      <requestedPrivileges>
        <requestedExecutionLevel level="asInvoker" uiAccess="false"/>
      </requestedPrivileges>
    </security>
  </trustInfo>
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1">
    <application>
      <supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/>
      <supportedOS Id="{1f676c76-80e1-4239-95bb-83d0f6d0da78}"/>
      <supportedOS Id="{4a2f28e3-53b9-4441-ba9c-d69d4a4a6e38}"/>
      <supportedOS Id="{35138b9a-5d96-4fbd-8e2d-a2440225f93a}"/>
    </application>
  </compatibility>
  <application xmlns="urn:schemas-microsoft-com:asm.v3">
    <windowsSettings>
      <dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true</dpiAware>
    </windowsSettings>
  </application>
</assembly>
`;

const MAIN_C = `#define __USE_MINGW_ANSI_STDIO 1
#define WIN32_LEAN_AND_MEAN
#define _WIN32_WINNT 0x0601
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>
#include <objbase.h>
#include <shobjidl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define IDI_APP_ICON 101
#define IDR_HTML_GZ  102
#define IDR_APP_ICO  103
#define PRIMARY_APP_PORT 3187

static const unsigned char *g_html_gz = NULL;
static DWORD g_html_gz_len = 0;
static const unsigned char *g_ico_data = NULL;
static DWORD g_ico_len = 0;

static CRITICAL_SECTION g_time_cs;
static ULONGLONG g_last_hb_ms = 0;
static ULONGLONG g_bye_ms = 0;
static volatile LONG g_running = 1;
static SOCKET g_listen_sock = INVALID_SOCKET;

static ULONGLONG now_ms(void) {
  return (ULONGLONG)GetTickCount64();
}

static void set_hb_now(void) {
  EnterCriticalSection(&g_time_cs);
  g_last_hb_ms = now_ms();
  g_bye_ms = 0;
  LeaveCriticalSection(&g_time_cs);
}

static void set_bye_now(void) {
  EnterCriticalSection(&g_time_cs);
  g_bye_ms = now_ms();
  LeaveCriticalSection(&g_time_cs);
}

static void get_times(ULONGLONG *out_hb, ULONGLONG *out_bye) {
  EnterCriticalSection(&g_time_cs);
  *out_hb = g_last_hb_ms;
  *out_bye = g_bye_ms;
  LeaveCriticalSection(&g_time_cs);
}

static int send_all(SOCKET s, const char *buf, int len) {
  int sent = 0;
  while (sent < len) {
    int n = send(s, buf + sent, len - sent, 0);
    if (n <= 0) return -1;
    sent += n;
  }
  return 0;
}

static void send_simple_response(
  SOCKET s,
  const char *status_line,
  const char *content_type,
  const char *extra_headers,
  const void *body,
  DWORD body_len
) {
  char hdr[1024];
  int hdr_len = snprintf(
    hdr,
    sizeof(hdr),
    "%s\\r\\n"
    "%s"
    "%s"
    "Content-Length: %lu\\r\\n"
    "Connection: close\\r\\n"
    "\\r\\n",
    status_line,
    content_type ? content_type : "",
    extra_headers ? extra_headers : "",
    (unsigned long)body_len
  );
  if (hdr_len > 0) {
    send_all(s, hdr, hdr_len);
  }
  if (body && body_len > 0) {
    send_all(s, (const char *)body, (int)body_len);
  }
}

static DWORD WINAPI handle_client_thread(LPVOID param) {
  SOCKET client = (SOCKET)(ULONG_PTR)param;
  DWORD timeout_ms = 5000;
  setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, (const char *)&timeout_ms, sizeof(timeout_ms));
  setsockopt(client, SOL_SOCKET, SO_SNDTIMEO, (const char *)&timeout_ms, sizeof(timeout_ms));

  char req[4096];
  int total = 0;
  while (total < (int)sizeof(req) - 1) {
    int n = recv(client, req + total, (int)sizeof(req) - 1 - total, 0);
    if (n <= 0) break;
    total += n;
    req[total] = '\\0';
    if (strstr(req, "\\r\\n\\r\\n") != NULL) break;
  }

  if (total > 0) {
    char method[16] = {0};
    char url_path[512] = {0};
    if (sscanf(req, "%15s %511s", method, url_path) == 2) {
      char *q = strchr(url_path, '?');
      if (q) *q = '\\0';

      if (strcmp(url_path, "/") == 0 || strcmp(url_path, "/index.html") == 0) {
        set_hb_now();
        send_simple_response(
          client,
          "HTTP/1.1 200 OK",
          "Content-Type: text/html; charset=utf-8\\r\\n",
          "Content-Encoding: gzip\\r\\nCache-Control: no-store, no-cache, must-revalidate\\r\\n",
          g_html_gz,
          g_html_gz_len
        );
      } else if (strcmp(url_path, "/favicon.ico") == 0) {
        send_simple_response(
          client,
          "HTTP/1.1 200 OK",
          "Content-Type: image/x-icon\\r\\n",
          "Cache-Control: public, max-age=86400\\r\\n",
          g_ico_data,
          g_ico_len
        );
      } else if (strcmp(url_path, "/_app_id") == 0) {
        static const char tag[] = "MOSAYIR_APP_V3";
        send_simple_response(
          client,
          "HTTP/1.1 200 OK",
          "Content-Type: text/plain; charset=utf-8\\r\\n",
          "Cache-Control: no-store\\r\\n",
          tag,
          (DWORD)(sizeof(tag) - 1)
        );
      } else if (strcmp(url_path, "/_hb") == 0) {
        set_hb_now();
        send_simple_response(client, "HTTP/1.1 204 No Content", NULL, "Cache-Control: no-store\\r\\n", NULL, 0);
      } else if (strcmp(url_path, "/_bye") == 0) {
        set_bye_now();
        send_simple_response(client, "HTTP/1.1 204 No Content", NULL, "Cache-Control: no-store\\r\\n", NULL, 0);
      } else {
        static const char nf[] = "Not Found";
        send_simple_response(
          client,
          "HTTP/1.1 404 Not Found",
          "Content-Type: text/plain; charset=utf-8\\r\\n",
          NULL,
          nf,
          (DWORD)(sizeof(nf) - 1)
        );
      }
    }
  }

  shutdown(client, SD_SEND);
  closesocket(client);
  return 0;
}

static DWORD WINAPI accept_loop_thread(LPVOID param) {
  (void)param;
  while (InterlockedCompareExchange(&g_running, 1, 1) == 1) {
    SOCKET c = accept(g_listen_sock, NULL, NULL);
    if (c == INVALID_SOCKET) {
      if (InterlockedCompareExchange(&g_running, 1, 1) == 0) break;
      Sleep(50);
      continue;
    }
    HANDLE h = CreateThread(NULL, 0, handle_client_thread, (LPVOID)(ULONG_PTR)c, 0, NULL);
    if (h) {
      CloseHandle(h);
    } else {
      closesocket(c);
    }
  }
  return 0;
}

static int probe_existing_port(unsigned short port, int *out_is_v3) {
  *out_is_v3 = 0;
  SOCKET s = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
  if (s == INVALID_SOCKET) return 0;

  DWORD timeout_ms = 500;
  setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, (const char *)&timeout_ms, sizeof(timeout_ms));
  setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, (const char *)&timeout_ms, sizeof(timeout_ms));

  struct sockaddr_in addr;
  memset(&addr, 0, sizeof(addr));
  addr.sin_family = AF_INET;
  addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  addr.sin_port = htons(port);

  int busy = 0;
  if (connect(s, (struct sockaddr *)&addr, sizeof(addr)) == 0) {
    busy = 1;
    static const char req[] = "GET /_app_id HTTP/1.0\\r\\nHost: localhost\\r\\n\\r\\n";
    send(s, req, (int)(sizeof(req) - 1), 0);
    char resp[512];
    int n = recv(s, resp, sizeof(resp) - 1, 0);
    if (n > 0) {
      resp[n] = '\\0';
      if (strstr(resp, "MOSAYIR_APP_V3") != NULL) {
        *out_is_v3 = 1;
      }
    }
  }
  closesocket(s);
  return busy;
}

static int file_exists_w(const wchar_t *path) {
  DWORD attr = GetFileAttributesW(path);
  return (attr != INVALID_FILE_ATTRIBUTES) && ((attr & FILE_ATTRIBUTE_DIRECTORY) == 0);
}

static void make_dir_recursive_w(const wchar_t *dir_path) {
  wchar_t tmp[MAX_PATH];
  size_t len = wcslen(dir_path);
  if (len == 0 || len >= MAX_PATH) return;
  wcscpy(tmp, dir_path);
  for (size_t i = 0; i < len; i++) {
    if (tmp[i] == L'\\\\' || tmp[i] == L'/') {
      if (i > 2) {
        tmp[i] = L'\\0';
        CreateDirectoryW(tmp, NULL);
        tmp[i] = L'\\\\';
      }
    }
  }
  CreateDirectoryW(tmp, NULL);
}

static void write_bytes_w(const wchar_t *path, const unsigned char *data, DWORD len) {
  if (!data || len == 0) return;
  HANDLE h = CreateFileW(path, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
  if (h == INVALID_HANDLE_VALUE) return;
  DWORD written = 0;
  WriteFile(h, data, len, &written, NULL);
  CloseHandle(h);
}

static int create_shortcut_w(
  const wchar_t *lnk_path,
  const wchar_t *target_exe,
  const wchar_t *args,
  const wchar_t *work_dir,
  const wchar_t *icon_path,
  const wchar_t *desc
) {
  IShellLinkW *psl = NULL;
  IPersistFile *ppf = NULL;
  HRESULT hr = CoCreateInstance(
    &CLSID_ShellLink,
    NULL,
    CLSCTX_INPROC_SERVER,
    &IID_IShellLinkW,
    (void **)&psl
  );
  if (FAILED(hr) || !psl) return 0;

  psl->lpVtbl->SetPath(psl, target_exe);
  if (args && args[0]) psl->lpVtbl->SetArguments(psl, args);
  if (work_dir && work_dir[0]) psl->lpVtbl->SetWorkingDirectory(psl, work_dir);
  if (icon_path && icon_path[0]) psl->lpVtbl->SetIconLocation(psl, icon_path, 0);
  if (desc && desc[0]) psl->lpVtbl->SetDescription(psl, desc);

  int saved = 0;
  hr = psl->lpVtbl->QueryInterface(psl, &IID_IPersistFile, (void **)&ppf);
  if (SUCCEEDED(hr) && ppf) {
    if (SUCCEEDED(ppf->lpVtbl->Save(ppf, lnk_path, TRUE))) {
      saved = 1;
    }
    ppf->lpVtbl->Release(ppf);
  }
  psl->lpVtbl->Release(psl);
  return saved;
}

static void strip_quotes_w(wchar_t *s) {
  size_t len = wcslen(s);
  if (len >= 2 && s[0] == L'\"' && s[len - 1] == L'\"') {
    memmove(s, s + 1, (len - 2) * sizeof(wchar_t));
    s[len - 2] = L'\\0';
  }
}

static int read_app_path_reg_w(HKEY root, REGSAM wow, const wchar_t *exe_name, wchar_t *out, DWORD out_chars) {
  wchar_t subkey[256];
  swprintf(subkey, 256, L"SOFTWARE\\\\Microsoft\\\\Windows\\\\CurrentVersion\\\\App Paths\\\\%ls", exe_name);
  HKEY hKey = NULL;
  if (RegOpenKeyExW(root, subkey, 0, KEY_READ | wow, &hKey) != ERROR_SUCCESS) return 0;
  wchar_t raw[MAX_PATH * 2] = {0};
  DWORD size_bytes = (DWORD)sizeof(raw) - (DWORD)sizeof(wchar_t);
  DWORD type = 0;
  LONG rc = RegQueryValueExW(hKey, NULL, NULL, &type, (LPBYTE)raw, &size_bytes);
  RegCloseKey(hKey);
  if (rc == ERROR_SUCCESS && (type == REG_SZ || type == REG_EXPAND_SZ)) {
    raw[(sizeof(raw) / sizeof(wchar_t)) - 1] = L'\\0';
    strip_quotes_w(raw);
    wchar_t expanded[MAX_PATH] = {0};
    DWORD n = ExpandEnvironmentStringsW(raw, expanded, MAX_PATH);
    if (n > 0 && n <= MAX_PATH) {
      strip_quotes_w(expanded);
      wcsncpy(out, expanded, out_chars - 1);
      out[out_chars - 1] = L'\\0';
      if (file_exists_w(out)) return 1;
    }
  }
  return 0;
}

static int find_chromium_app_browser(wchar_t *out, DWORD out_chars) {
  static const wchar_t *candidates_names[] = { L"msedge.exe", L"chrome.exe", L"brave.exe" };
  for (int i = 0; i < 3; i++) {
    if (read_app_path_reg_w(HKEY_LOCAL_MACHINE, KEY_WOW64_64KEY, candidates_names[i], out, out_chars)) return 1;
    if (read_app_path_reg_w(HKEY_LOCAL_MACHINE, KEY_WOW64_32KEY, candidates_names[i], out, out_chars)) return 1;
    if (read_app_path_reg_w(HKEY_CURRENT_USER, 0, candidates_names[i], out, out_chars)) return 1;
  }

  wchar_t pf86[MAX_PATH] = {0}, pf64[MAX_PATH] = {0}, pf64_native[MAX_PATH] = {0}, local[MAX_PATH] = {0};
  GetEnvironmentVariableW(L"ProgramFiles(x86)", pf86, MAX_PATH);
  GetEnvironmentVariableW(L"ProgramFiles", pf64, MAX_PATH);
  GetEnvironmentVariableW(L"ProgramW6432", pf64_native, MAX_PATH);
  GetEnvironmentVariableW(L"LOCALAPPDATA", local, MAX_PATH);

  const wchar_t *roots[4] = { pf86, pf64, pf64_native, local };
  const wchar_t *suffixes[] = {
    L"\\\\Microsoft\\\\Edge\\\\Application\\\\msedge.exe",
    L"\\\\Google\\\\Chrome\\\\Application\\\\chrome.exe",
    L"\\\\BraveSoftware\\\\Brave-Browser\\\\Application\\\\brave.exe"
  };

  for (int s = 0; s < 3; s++) {
    for (int r = 0; r < 4; r++) {
      if (!roots[r][0]) continue;
      swprintf(out, out_chars, L"%ls%ls", roots[r], suffixes[s]);
      if (file_exists_w(out)) return 1;
    }
  }
  return 0;
}

static int load_embedded_resource(int res_id, const unsigned char **out_ptr, DWORD *out_len) {
  HRSRC hRes = FindResourceA(NULL, MAKEINTRESOURCEA(res_id), (LPCSTR)10);
  if (!hRes) return 0;
  DWORD sz = SizeofResource(NULL, hRes);
  HGLOBAL hData = LoadResource(NULL, hRes);
  if (!hData || sz == 0) return 0;
  const void *p = LockResource(hData);
  if (!p) return 0;
  *out_ptr = (const unsigned char *)p;
  *out_len = sz;
  return 1;
}

int WINAPI WinMain(HINSTANCE hInst, HINSTANCE hPrev, LPSTR lpCmd, int nShow) {
  (void)hInst;
  (void)hPrev;
  (void)nShow;

  InitializeCriticalSection(&g_time_cs);

  if (!load_embedded_resource(IDR_HTML_GZ, &g_html_gz, &g_html_gz_len)) {
    MessageBoxW(NULL, L"تعذر تحميل بيانات التطبيق الداخلية.", L"مسيّر الغيابات", MB_ICONERROR | MB_OK | MB_RTLREADING | MB_RIGHT);
    DeleteCriticalSection(&g_time_cs);
    return 1;
  }
  load_embedded_resource(IDR_APP_ICO, &g_ico_data, &g_ico_len);

  wchar_t local_app[MAX_PATH] = {0};
  if (!GetEnvironmentVariableW(L"LOCALAPPDATA", local_app, MAX_PATH) || !local_app[0]) {
    GetTempPathW(MAX_PATH, local_app);
  }
  wchar_t install_dir[MAX_PATH] = {0};
  wchar_t installed_exe[MAX_PATH] = {0};
  wchar_t old_exe[MAX_PATH] = {0};
  wchar_t installed_ico[MAX_PATH] = {0};
  wchar_t self_exe[MAX_PATH] = {0};

  swprintf(install_dir, MAX_PATH, L"%ls\\\\MosayirAlghiyabatApp", local_app);
  swprintf(installed_exe, MAX_PATH, L"%ls\\\\mosayir-alghiyabat.exe", install_dir);
  swprintf(old_exe, MAX_PATH, L"%ls\\\\mosayir-alghiyabat.old", install_dir);
  swprintf(installed_ico, MAX_PATH, L"%ls\\\\app.ico", install_dir);
  GetModuleFileNameW(NULL, self_exe, MAX_PATH);

  int has_run_flag = (lpCmd && (strstr(lpCmd, "--run") != NULL || strstr(lpCmd, "--no-install") != NULL));
  int is_in_install_dir = (_wcsicmp(self_exe, installed_exe) == 0);

  if (!has_run_flag && !is_in_install_dir) {
    int ans = MessageBoxW(
      NULL,
      L"مرحبًا بك في تطبيق «مسيّر الغيابات والتقرير اليومي».\\n\\n"
      L"هل تريد تثبيت التطبيق الآن على سطح المكتب (Fond d'écran) وقائمة ابدأ ليفتح مباشرة كتطبيق مستقل؟\\n\\n"
      L"• اضغط «نعم» للتثبيت الدائم وإنشاء أيقونة على سطح المكتب.\\n"
      L"• اضغط «لا» للتشغيل السريع فقط دون تثبيت.",
      L"تثبيت مسيّر الغيابات على الكمبيوتر",
      MB_YESNOCANCEL | MB_ICONQUESTION | MB_DEFBUTTON1 | MB_RTLREADING | MB_RIGHT
    );

    if (ans == IDCANCEL) {
      DeleteCriticalSection(&g_time_cs);
      return 0;
    }

    if (ans == IDYES) {
      make_dir_recursive_w(install_dir);
      write_bytes_w(installed_ico, g_ico_data, g_ico_len);
      if (file_exists_w(installed_exe)) {
        DeleteFileW(old_exe);
        MoveFileExW(installed_exe, old_exe, MOVEFILE_REPLACE_EXISTING);
      }
      const wchar_t *shortcut_target = installed_exe;
      if (!CopyFileW(self_exe, installed_exe, FALSE)) {
        shortcut_target = self_exe;
      }

      HRESULT com_hr = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);
      wchar_t desktop_dir[MAX_PATH] = {0};
      wchar_t programs_dir[MAX_PATH] = {0};

      if (SHGetFolderPathW(NULL, CSIDL_DESKTOPDIRECTORY, NULL, 0, desktop_dir) == S_OK && desktop_dir[0]) {
        wchar_t desktop_lnk[MAX_PATH] = {0};
        swprintf(desktop_lnk, MAX_PATH, L"%ls\\\\مسيّر الغيابات.lnk", desktop_dir);
        create_shortcut_w(
          desktop_lnk,
          shortcut_target,
          L"--run",
          install_dir,
          installed_ico,
          L"مسيّر الغيابات والتقرير اليومي"
        );
        SHChangeNotify(SHCNE_CREATE, SHCNF_PATHW, desktop_lnk, NULL);
      }

      if (SHGetFolderPathW(NULL, CSIDL_PROGRAMS, NULL, 0, programs_dir) == S_OK && programs_dir[0]) {
        wchar_t start_lnk[MAX_PATH] = {0};
        swprintf(start_lnk, MAX_PATH, L"%ls\\\\مسيّر الغيابات.lnk", programs_dir);
        create_shortcut_w(
          start_lnk,
          shortcut_target,
          L"--run",
          install_dir,
          installed_ico,
          L"مسيّر الغيابات والتقرير اليومي"
        );
      }

      SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, NULL, NULL);
      if (SUCCEEDED(com_hr)) CoUninitialize();
    }
  }

  WSADATA wsa;
  if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) {
    MessageBoxW(NULL, L"تعذر تهيئة خدمة التشغيل المحلي.", L"مسيّر الغيابات", MB_ICONERROR | MB_OK | MB_RTLREADING | MB_RIGHT);
    DeleteCriticalSection(&g_time_cs);
    return 1;
  }

  unsigned short bound_port = PRIMARY_APP_PORT;
  int started_server = 0;
  int port_busy = 0;
  int is_v3_alive = 0;
  port_busy = probe_existing_port(PRIMARY_APP_PORT, &is_v3_alive);

  if (!is_v3_alive) {
    g_listen_sock = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (g_listen_sock == INVALID_SOCKET) {
      MessageBoxW(NULL, L"تعذر إنشاء منفذ التشغيل المحلي للتطبيق.", L"مسيّر الغيابات", MB_ICONERROR | MB_OK | MB_RTLREADING | MB_RIGHT);
      WSACleanup();
      DeleteCriticalSection(&g_time_cs);
      return 1;
    }

    int opt = 1;
    setsockopt(g_listen_sock, SOL_SOCKET, SO_REUSEADDR, (const char *)&opt, sizeof(opt));

    struct sockaddr_in addr;
    memset(&addr, 0, sizeof(addr));
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    addr.sin_port = htons(port_busy ? 0 : PRIMARY_APP_PORT);

    if (bind(g_listen_sock, (struct sockaddr *)&addr, sizeof(addr)) != 0) {
      addr.sin_port = 0;
      if (bind(g_listen_sock, (struct sockaddr *)&addr, sizeof(addr)) != 0) {
        MessageBoxW(NULL, L"تعذر حجز منفذ محلي لتشغيل التطبيق.", L"مسيّر الغيابات", MB_ICONERROR | MB_OK | MB_RTLREADING | MB_RIGHT);
        closesocket(g_listen_sock);
        WSACleanup();
        DeleteCriticalSection(&g_time_cs);
        return 1;
      }
    }

    int addr_len = sizeof(addr);
    if (getsockname(g_listen_sock, (struct sockaddr *)&addr, &addr_len) == 0) {
      bound_port = ntohs(addr.sin_port);
    }

    if (listen(g_listen_sock, 32) != 0) {
      MessageBoxW(NULL, L"تعذر بدء خادم التطبيق المحلي.", L"مسيّر الغيابات", MB_ICONERROR | MB_OK | MB_RTLREADING | MB_RIGHT);
      closesocket(g_listen_sock);
      WSACleanup();
      DeleteCriticalSection(&g_time_cs);
      return 1;
    }

    set_hb_now();
    HANDLE accept_thread = CreateThread(NULL, 0, accept_loop_thread, NULL, 0, NULL);
    if (accept_thread) CloseHandle(accept_thread);
    started_server = 1;
  }

  wchar_t profile_dir[MAX_PATH] = {0};
  swprintf(profile_dir, MAX_PATH, L"%ls\\\\Profile", install_dir);
  make_dir_recursive_w(profile_dir);

  wchar_t browser_exe[MAX_PATH] = {0};
  int launched_app_process = 0;
  PROCESS_INFORMATION pi;
  memset(&pi, 0, sizeof(pi));

  if (find_chromium_app_browser(browser_exe, MAX_PATH)) {
    wchar_t cmd_line[2048];
    swprintf(
      cmd_line,
      2048,
      L"\\"%ls\\" \\"--app=http://localhost:%u/\\" \\"--user-data-dir=%ls\\" --window-size=1280,840 --no-first-run --no-default-browser-check --disable-features=msEdgeStartupBoost",
      browser_exe,
      (unsigned int)bound_port,
      profile_dir
    );
    STARTUPINFOW si;
    memset(&si, 0, sizeof(si));
    si.cb = sizeof(si);
    if (CreateProcessW(browser_exe, cmd_line, NULL, NULL, FALSE, 0, NULL, NULL, &si, &pi)) {
      launched_app_process = 1;
    } else {
      swprintf(
        cmd_line,
        2048,
        L"\\"%ls\\" \\"--app=http://localhost:%u/\\" --window-size=1280,840 --no-first-run --no-default-browser-check",
        browser_exe,
        (unsigned int)bound_port
      );
      memset(&si, 0, sizeof(si));
      si.cb = sizeof(si);
      if (CreateProcessW(browser_exe, cmd_line, NULL, NULL, FALSE, 0, NULL, NULL, &si, &pi)) {
        launched_app_process = 1;
      }
    }
  }

  if (!launched_app_process) {
    wchar_t url[128];
    swprintf(url, 128, L"http://localhost:%u/", (unsigned int)bound_port);
    HINSTANCE se = ShellExecuteW(NULL, L"open", url, NULL, NULL, SW_SHOWNORMAL);
    if ((INT_PTR)se <= 32) {
      MessageBoxW(
        NULL,
        L"يرجى تثبيت متصفح Microsoft Edge أو Google Chrome ثم إعادة فتح التطبيق.",
        L"مسيّر الغيابات",
        MB_ICONWARNING | MB_OK | MB_RTLREADING | MB_RIGHT
      );
    }
  }

  if (started_server) {
    ULONGLONG launch_ms = now_ms();
    int proc_handed_off = 0;

    for (;;) {
      if (launched_app_process && !proc_handed_off) {
        DWORD wait_res = WaitForSingleObject(pi.hProcess, 1000);
        if (wait_res == WAIT_OBJECT_0) {
          if ((now_ms() - launch_ms) > 4500) {
            break;
          }
          proc_handed_off = 1;
        }
      } else {
        Sleep(1000);
        ULONGLONG hb = 0, bye = 0;
        get_times(&hb, &bye);
        ULONGLONG cur = now_ms();
        if (bye > 0 && (cur - bye) > 2500 && hb <= bye) {
          break;
        }
        if ((cur - hb) > 180000) {
          break;
        }
      }
    }

    InterlockedExchange(&g_running, 0);
    if (g_listen_sock != INVALID_SOCKET) {
      closesocket(g_listen_sock);
      g_listen_sock = INVALID_SOCKET;
    }
  }

  if (launched_app_process) {
    if (pi.hThread) CloseHandle(pi.hThread);
    if (pi.hProcess) CloseHandle(pi.hProcess);
  }

  WSACleanup();
  DeleteCriticalSection(&g_time_cs);
  return 0;
}
`;

const HEARTBEAT_SCRIPT = `<script>(function(){try{setInterval(function(){fetch('/_hb',{cache:'no-store'}).catch(function(){});},3500);window.addEventListener('beforeunload',function(){try{if(navigator.sendBeacon)navigator.sendBeacon('/_bye');}catch(e){}});}catch(e){}})();</script>`;

const INSTALL_BAT = `@echo off
setlocal
set "DIR=%~dp0"
set "EXE=%DIR%mosayir-alghiyabat.exe"
if not exist "%EXE%" (
  echo Missing mosayir-alghiyabat.exe
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Unblock-File -Path '%EXE%' } catch {}" >nul 2>&1
start "" "%EXE%"
exit /b 0
`;

const README_AR = `مسيّر الغيابات والتقرير اليومي — تطبيق الكمبيوتر (Windows)
================================================================

1) فكّ الضغط عن الملف في أي مجلد أو شغّل مباشرة:
   - Install_Mosayir_App.bat  (موصى به — يزيل حظر Windows تلقائياً ويثبّت أيقونة سطح المكتب)
   - أو شغّل مباشرة: mosayir-alghiyabat.exe

2) إذا ظهرت رسالة حماية Windows SmartScreen:
   اضغط على "معلومات إضافية / More info" ثم "تشغيل على أي حال / Run anyway".

3) عند اختيار "نعم" يتم إنشاء أيقونة باسم «مسيّر الغيابات» مباشرة على سطح المكتب.
`;

function main() {
  if (!fs.existsSync(HTML_PATH)) {
    throw new Error(`Missing standalone HTML at ${HTML_PATH}. Run build-standalone-html.mjs first.`);
  }
  if (!fs.existsSync(ICON_PNG_PATH)) {
    throw new Error(`Missing icon PNG at ${ICON_PNG_PATH}.`);
  }

  fs.rmSync(TMP_DIR, { recursive: true, force: true });
  fs.mkdirSync(TMP_DIR, { recursive: true });

  const rawHtml = fs.readFileSync(HTML_PATH, 'utf8');
  const injectedHtml = rawHtml.includes('</body>')
    ? rawHtml.replace('</body>', () => `${HEARTBEAT_SCRIPT}\n</body>`)
    : `${rawHtml}\n${HEARTBEAT_SCRIPT}`;

  const gzBuf = zlib.gzipSync(Buffer.from(injectedHtml, 'utf8'), { level: 9 });
  const gzPath = path.join(TMP_DIR, 'payload.html.gz');
  fs.writeFileSync(gzPath, gzBuf);

  const icoPath = path.join(TMP_DIR, 'app.ico');
  execFileSync(
    'convert',
    [ICON_PNG_PATH, '-define', 'icon:auto-resize=256,128,64,48,32,16', icoPath],
    { stdio: 'inherit' }
  );

  const manifestPath = path.join(TMP_DIR, 'app.manifest');
  fs.writeFileSync(manifestPath, APP_MANIFEST, 'utf8');

  const rcContent = `#include <windows.h>
1 24 "app.manifest"
101 ICON "app.ico"
102 RCDATA "payload.html.gz"
103 RCDATA "app.ico"

1 VERSIONINFO
FILEVERSION 2,2,0,0
PRODUCTVERSION 2,2,0,0
FILEFLAGSMASK 0x3fL
FILEFLAGS 0x0L
FILEOS 0x40004L
FILETYPE 0x1L
FILESUBTYPE 0x0L
BEGIN
  BLOCK "StringFileInfo"
  BEGIN
    BLOCK "040904b0"
    BEGIN
      VALUE "CompanyName", "CEM Abou Bakr Ali Bouamama 2 - Oran"
      VALUE "FileDescription", "Mosayir Alghiyabat Desktop App"
      VALUE "FileVersion", "2.2.0.0"
      VALUE "InternalName", "mosayir-alghiyabat"
      VALUE "OriginalFilename", "mosayir-alghiyabat.exe"
      VALUE "ProductName", "Mosayir Alghiyabat"
      VALUE "ProductVersion", "2.2.0.0"
    END
  END
  BLOCK "VarFileInfo"
  BEGIN
    VALUE "Translation", 0x409, 1200
  END
END
`;

  const rcPath = path.join(TMP_DIR, 'resource.rc');
  const resObjPath = path.join(TMP_DIR, 'resource.o');
  const mainCPath = path.join(TMP_DIR, 'main.c');

  fs.writeFileSync(rcPath, rcContent, 'utf8');
  fs.writeFileSync(mainCPath, MAIN_C, 'utf8');

  execFileSync('i686-w64-mingw32-windres', ['resource.rc', '-O', 'coff', '-o', resObjPath], {
    cwd: TMP_DIR,
    stdio: 'inherit',
  });

  fs.mkdirSync(path.dirname(OUT_EXE_PATH), { recursive: true });
  execFileSync(
    'i686-w64-mingw32-gcc',
    [
      '-Wall',
      '-Wextra',
      '-finput-charset=UTF-8',
      '-O2',
      '-s',
      '-mwindows',
      mainCPath,
      resObjPath,
      '-o',
      OUT_EXE_PATH,
      '-lws2_32',
      '-ladvapi32',
      '-lshell32',
      '-lole32',
      '-luuid',
    ],
    {
      cwd: TMP_DIR,
      stdio: 'inherit',
    }
  );

  // Build unblocked Windows ZIP package alongside EXE
  const zipStaging = path.join(TMP_DIR, 'zip_pkg');
  fs.mkdirSync(zipStaging, { recursive: true });
  fs.copyFileSync(OUT_EXE_PATH, path.join(zipStaging, 'mosayir-alghiyabat.exe'));
  fs.writeFileSync(path.join(zipStaging, 'Install_Mosayir_App.bat'), INSTALL_BAT.replace(/\n/g, '\r\n'), 'utf8');
  fs.writeFileSync(path.join(zipStaging, 'README-AR.txt'), `\uFEFF${README_AR.replace(/\n/g, '\r\n')}`, 'utf8');

  if (fs.existsSync(OUT_ZIP_PATH)) {
    fs.unlinkSync(OUT_ZIP_PATH);
  }
  execFileSync(
    'zip',
    ['-q', '-9', OUT_ZIP_PATH, 'mosayir-alghiyabat.exe', 'Install_Mosayir_App.bat', 'README-AR.txt'],
    { cwd: zipStaging, stdio: 'inherit' }
  );

  fs.rmSync(TMP_DIR, { recursive: true, force: true });
  const exeStat = fs.statSync(OUT_EXE_PATH);
  const zipStat = fs.statSync(OUT_ZIP_PATH);
  console.log(`Built Universal Windows EXE: ${OUT_EXE_PATH} (${(exeStat.size / (1024 * 1024)).toFixed(2)} MB)`);
  console.log(`Built Windows Installer ZIP: ${OUT_ZIP_PATH} (${(zipStat.size / (1024 * 1024)).toFixed(2)} MB)`);
}

main();
