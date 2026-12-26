// Included only by the managed Windows overlay, after FeimoSettings.hpp.
#include <windowsx.h>

namespace feimo {
class BedtimeLamp {
public:
    void tick(const AppState& app) {
        const auto now = GetTickCount64();
        if (now < nextCheck) return;
        nextCheck = now + 50;
        if (!app.isVisible || app.hiddenByFullscreen || !IsWindowVisible(app.hwnd) ||
            app.settings.fullClickThrough || app.settings.isEditMode || app.isDragging ||
            app.rButtonDown || (app.settings.obsCaptureMode && app.settings.obsHideDesktop) ||
            managedHost().bedtimeToken.empty()) {
            hide();
            return;
        }

        RECT cat = {};
        POINT cursor = {};
        if (!GetWindowRect(app.hwnd, &cat) || !GetCursorPos(&cursor)) {
            hide();
            return;
        }
        const bool insideLamp = shown && buttonHit(cursor) && WindowFromPoint(cursor) == window;
        if (pressed && !insideLamp && !(GetAsyncKeyState(VK_LBUTTON) & 0x8000)) {
            pressed = false;
            if (GetCapture() == window) ReleaseCapture();
        }
        const bool insideCat = !insideLamp && hoveringCat(app, cat, cursor);
        if (!shown) {
            if (!insideCat || (GetAsyncKeyState(VK_LBUTTON) & 0x8000)) {
                enteredAt = 0;
                return;
            }
            if (!enteredAt) enteredAt = now;
            if (now - enteredAt < 3000 || !show(app, cat)) return;
            lastNearAt = now;
        }
        if (insideCat || insideLamp || pressed) lastNearAt = now;
        if (now - lastNearAt > 850) {
            hide();
            return;
        }
        if (!EqualRect(&cat, &lastCat)) {
            const RECT target = placement(app, cat);
            if (!present(target, insideLamp)) {
                hide();
                return;
            }
            lastCat = cat;
        } else if (hovered != insideLamp) {
            present(bounds, insideLamp);
        }
    }

private:
    static constexpr int width = 32, height = 44;
    HWND window = nullptr;
    RECT bounds = {}, lastCat = {};
    ULONGLONG nextCheck = 0, enteredAt = 0, lastNearAt = 0;
    bool shown = false, hovered = false, pressed = false;

    static bool hoveringCat(const AppState& app, const RECT& cat, POINT cursor) {
        if (!PtInRect(&cat, cursor) || WindowFromPoint(cursor) != app.hwnd) return false;
        const Pt raw = {
            (cursor.x - cat.left) * CatPhysics::CanvasWidth / (cat.right - cat.left),
            (cursor.y - cat.top) * CatPhysics::CanvasHeight / (cat.bottom - cat.top)
        };
        const auto point = CatRenderer::canvasPointToCatSpace(raw, app.settings.flipHorizontal, app.settings.rotationDeg);
        return CatRenderer::hitTest(point, app.physics, activeSkin(app)) != CatHitZone::None;
    }

    static RECT placement(const AppState& app, const RECT& cat) {
        const auto getDpi = reinterpret_cast<UINT(WINAPI*)(HWND)>(
            GetProcAddress(GetModuleHandleW(L"user32.dll"), "GetDpiForWindow"));
        const int windowDpi = getDpi ? getDpi(app.hwnd) : 0;
        const int dpi = windowDpi > 0 ? windowDpi : 96;
        const LONG w = MulDiv(width, dpi, 96), h = MulDiv(height, dpi, 96);
        const LONG gap = MulDiv(8, dpi, 96);
        MONITORINFO monitor = { sizeof(MONITORINFO) };
        const HMONITOR display = MonitorFromRect(&cat, MONITOR_DEFAULTTONEAREST);
        if (!GetMonitorInfoW(display, &monitor)) SystemParametersInfoW(SPI_GETWORKAREA, 0, &monitor.rcWork, 0);
        const auto& work = monitor.rcWork;
        const LONG y = std::clamp(cat.top + (cat.bottom - cat.top) / 3, work.top,
                                  std::max(work.top, work.bottom - h));
        LONG left = cat.left, right = cat.right;
        // The cat's layered window includes transparent padding. Place the lamp beside its visible pixels.
        if (app.dibBits && app.settings.obsCaptureMode != 2 &&
            app.bufW == cat.right - cat.left && app.bufH == cat.bottom - cat.top) {
            const auto* pixels = static_cast<const std::uint32_t*>(app.dibBits);
            LONG contentLeft = app.bufW, contentRight = -1;
            const LONG first = std::max(0L, y - cat.top), last = std::min(static_cast<LONG>(app.bufH), y + h - cat.top);
            for (LONG row = first; row < last; row++) {
                const auto* line = pixels + row * app.bufW;
                for (LONG x = 0; x < contentLeft; x++) {
                    if (line[x] >> 24) { contentLeft = x; break; }
                }
                for (LONG x = app.bufW - 1; x > contentRight; x--) {
                    if (line[x] >> 24) { contentRight = x; break; }
                }
            }
            if (contentRight >= contentLeft) {
                left = cat.left + contentLeft;
                right = cat.left + contentRight + 1;
            }
        }

        LONG x = right + gap;
        if (x + w > work.right - gap && left - gap - w >= work.left + gap) x = left - gap - w;
        x = std::clamp(x, work.left, std::max(work.left, work.right - w));
        return { x, y, x + w, y + h };
    }

    bool buttonHit(POINT point) const {
        if (!PtInRect(&bounds, point)) return false;
        const double x = (point.x - bounds.left) * double(width) / (bounds.right - bounds.left) - 16;
        const double y = (point.y - bounds.top) * double(height) / (bounds.bottom - bounds.top) - 28;
        return x * x + y * y <= 15.5 * 15.5;
    }

    bool show(const AppState& app, const RECT& cat) {
        if (!window) {
            auto instance = GetModuleHandleW(nullptr);
            WNDCLASSW klass = {};
            klass.hInstance = instance;
            klass.lpfnWndProc = handleMessage;
            klass.lpszClassName = L"FeimoPublicKeyboardBedtimeLamp";
            klass.hCursor = LoadCursorW(nullptr, IDC_HAND);
            if (!RegisterClassW(&klass) && GetLastError() != ERROR_CLASS_ALREADY_EXISTS) return false;
            window = CreateWindowExW(WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, klass.lpszClassName,
                L"晚安熄灯", WS_POPUP, 0, 0, 0, 0, app.hwnd, nullptr, instance, this);
            if (!window) return false;
        }
        if (!present(placement(app, cat), false)) return false;
        lastCat = cat;
        shown = true;
        ShowWindow(window, SW_SHOWNOACTIVATE);
        return true;
    }

    void hide() {
        enteredAt = 0;
        if (!shown) return;
        shown = false;
        pressed = false;
        if (GetCapture() == window) ReleaseCapture();
        ShowWindow(window, SW_HIDE);
    }

    bool present(const RECT& target, bool highlight) {
        SIZE size = { target.right - target.left, target.bottom - target.top };
        HDC dc = CreateCompatibleDC(nullptr);
        if (!dc) return false;
        BITMAPINFO info = {};
        info.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
        info.bmiHeader.biWidth = size.cx;
        info.bmiHeader.biHeight = -size.cy;
        info.bmiHeader.biPlanes = 1;
        info.bmiHeader.biBitCount = 32;
        info.bmiHeader.biCompression = BI_RGB;
        void* pixels = nullptr;
        HBITMAP bitmap = CreateDIBSection(dc, &info, DIB_RGB_COLORS, &pixels, nullptr, 0);
        if (!bitmap) {
            DeleteDC(dc);
            return false;
        }
        const auto saved = SelectObject(dc, bitmap);
        {
            using namespace Gdiplus;
            Bitmap image(size.cx, size.cy, size.cx * 4, PixelFormat32bppPARGB, static_cast<BYTE*>(pixels));
            Graphics g(&image);
            g.Clear(Color(0, 0, 0, 0));
            g.SetSmoothingMode(SmoothingModeAntiAlias);
            g.ScaleTransform(float(size.cx) / width, float(size.cy) / height);
            Pen cord(Color(224, 99, 112, 123), 1.5f);
            cord.SetStartCap(LineCapRound);
            g.DrawLine(&cord, 16.0f, 1.0f, 16.0f, 16.0f);
            SolidBrush face(highlight ? Color(252, 234, 240, 244) : Color(248, 255, 255, 255));
            g.FillEllipse(&face, 0.5f, 12.5f, 31.0f, 31.0f);
            g.TranslateTransform(6.0f, 18.0f);
            g.ScaleTransform(0.8333f, 0.8333f);
            SolidBrush ink(Color(255, 27, 36, 45));
            // Reicon Filled Lamp2 silhouette, drawn as native curves.
            GraphicsPath shade;
            shade.AddBezier(12.5f, 5.48f, 17.11f, 5.71f, 20.78f, 9.51f, 20.78f, 14.18f);
            shade.AddLine(20.78f, 14.18f, 20.78f, 16.12f);
            shade.AddBezier(20.78f, 16.12f, 20.78f, 17.22f, 19.88f, 18.12f, 18.78f, 18.12f);
            shade.AddLine(18.78f, 18.12f, 5.22f, 18.12f);
            shade.AddBezier(5.22f, 18.12f, 4.12f, 18.12f, 3.22f, 17.22f, 3.22f, 16.12f);
            shade.AddLine(3.22f, 16.12f, 3.22f, 14.18f);
            shade.AddBezier(3.22f, 14.18f, 3.22f, 9.51f, 6.89f, 5.71f, 11.5f, 5.48f);
            shade.CloseFigure();
            g.FillPath(&ink, &shade);
            g.FillRectangle(&ink, 11.25f, 2.5f, 1.5f, 3.1f);
            g.FillEllipse(&ink, 11.25f, 1.75f, 1.5f, 1.5f);
            GraphicsPath bulb;
            bulb.AddLine(8.8f, 19.1f, 15.2f, 19.1f);
            bulb.AddBezier(15.2f, 19.1f, 14.8f, 23.2f, 9.2f, 23.2f, 8.8f, 19.1f);
            bulb.CloseFigure();
            g.FillPath(&ink, &bulb);
        }
        POINT origin = { target.left, target.top }, source = {};
        BLENDFUNCTION blend = { AC_SRC_OVER, 0, 255, AC_SRC_ALPHA };
        const bool ok = UpdateLayeredWindow(window, nullptr, &origin, &size, dc, &source, 0, &blend, ULW_ALPHA);
        SelectObject(dc, saved);
        DeleteObject(bitmap);
        DeleteDC(dc);
        if (ok) {
            bounds = target;
            hovered = highlight;
        }
        return ok;
    }

    static LRESULT CALLBACK handleMessage(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
        if (msg == WM_NCCREATE) {
            auto* create = reinterpret_cast<const CREATESTRUCTW*>(lParam);
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(create->lpCreateParams));
        }
        auto* lamp = reinterpret_cast<BedtimeLamp*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
        if (!lamp) return DefWindowProcW(hwnd, msg, wParam, lParam);
        if (msg == WM_MOUSEACTIVATE) return MA_NOACTIVATE;
        if (msg == WM_NCHITTEST) {
            const POINT point = { GET_X_LPARAM(lParam), GET_Y_LPARAM(lParam) };
            return lamp->buttonHit(point) ? HTCLIENT : HTTRANSPARENT;
        }
        if (msg == WM_LBUTTONDOWN && lamp->shown) {
            lamp->pressed = true;
            SetCapture(hwnd);
            return 0;
        }
        if (msg == WM_LBUTTONUP) {
            POINT cursor = { GET_X_LPARAM(lParam), GET_Y_LPARAM(lParam) };
            const bool clicked = lamp->shown && lamp->pressed && ClientToScreen(hwnd, &cursor) && lamp->buttonHit(cursor);
            lamp->pressed = false;
            if (GetCapture() == hwnd) ReleaseCapture();
            if (clicked) {
                lamp->hide();
                write(L"bedtime", managedHost().bedtimeToken);
            }
            return 0;
        }
        if (msg == WM_CAPTURECHANGED) lamp->pressed = false;
        if (msg == WM_NCDESTROY) lamp->window = nullptr;
        return DefWindowProcW(hwnd, msg, wParam, lParam);
    }
};

void tickBedtimeLamp(const AppState& app) {
    static BedtimeLamp lamp;
    lamp.tick(app);
}
} // namespace feimo
