#!/usr/bin/env python3
"""
可选的移动端布局/交互检查（需要 Python Playwright + 本机 Chromium/Edge）。

用法:
    python tests/mobile_check.py [--out tests/artifacts]

说明:
  - 启动临时本地 HTTP 服务，避免 file:// 下 localStorage 被浏览器禁用。
  - 只验证 Chromium 内核（Edge/Chrome）在 320/360/390/430px 下的布局与交互。
  - 无法在 Linux/Windows 上验证 iOS Safari、软键盘、真机安全区；
    未验证项会在输出中明确列出，不声称已验证。
"""
import argparse
import http.server
import json
import os
import socket
import sys
import threading
import time
from pathlib import Path

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    print("SKIP: Python Playwright 未安装（pip install playwright）")
    sys.exit(0)

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS = ROOT / "tests" / "artifacts"
HTML_CANDIDATES = ["SoluCalc.html", "index.html"]
HTML_NAME = next((name for name in HTML_CANDIDATES if (ROOT / name).exists()), None)


def find_browser():
    env = os.environ.get("PLAYWRIGHT_CHROMIUM_EXECUTABLE")
    candidates = [
        env,
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ]
    for path in candidates:
        if path and Path(path).exists():
            return path
    return None


def start_server(directory, html_name):
    class Handler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(directory), **kwargs)

        def log_message(self, *args):
            pass

    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, f"http://127.0.0.1:{port}/{html_name}"


OVERFLOW_JS = """
() => {
  const vw = window.innerWidth;
  const bad = [];
  document.querySelectorAll('body *').forEach(el => {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return;
    if (style.position === 'fixed') return;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return;
    if (r.right > vw + 1 || r.left < -1) {
      bad.push({tag: el.tagName, cls: el.className, right: Math.round(r.right), left: Math.round(r.left), text: (el.textContent || '').slice(0, 40)});
    }
  });
  return {
    docScroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
    bad: bad.slice(0, 12)
  };
}
"""

TOUCH_JS = """
() => {
  const sel = 'button, input, .unit-picker, .quick-chip, .option-chip, .tab-item, .mode-tab, .pkad-change, .reg-hint-change, .toggle-btn, .toggle-switch, .result-hint, .reagent-delete, .reagent-item, .history-item, .buffer-select-row, .radio-chip, .picker-item';
  const small = [];
  document.querySelectorAll(sel).forEach(el => {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    // 移动端主操作目标按约 44px 高检查；留 0.5px 子像素容差
    if (r.height < 43.5 || r.width < 24) {
      small.push({tag: el.tagName, cls: el.className, w: Math.round(r.width), h: Math.round(r.height), text: (el.textContent || el.placeholder || '').slice(0, 30)});
    }
  });
  return small.slice(0, 20);
}
"""


def check_width(browser, url, width, out_dir):
    errors = []
    warnings = []
    context = browser.new_context(
        viewport={"width": width, "height": 740},
        device_scale_factor=2,
        is_mobile=True,
        has_touch=True,
    )
    page = context.new_page()
    page_errors = []
    page.on("pageerror", lambda exc: page_errors.append("pageerror: " + str(exc)))
    page.on("console", lambda msg: page_errors.append("console: " + msg.text) if msg.type == "error" else None)
    page.goto(url, wait_until="load")
    page.wait_for_timeout(300)

    viewport = page.locator('meta[name="viewport"]').get_attribute("content") or ""
    if "maximum-scale" in viewport or "user-scalable" in viewport:
        errors.append("viewport 仍禁止缩放: " + viewport)

    tab_names = ["mole", "mix", "buffer", "media", "reagents", "settings"]
    for idx, name in enumerate(tab_names):
        page.locator(f".tab-item[data-index='{idx}']").click()
        page.wait_for_timeout(120)
        info = page.evaluate(OVERFLOW_JS)
        if info["docScroll"] > info["client"] + 1:
            errors.append(f"{width}px/{name}: 页面横向滚动 {info['docScroll']} > {info['client']}")
        for bad in info["bad"]:
            errors.append(f"{width}px/{name}: 元素越界 {bad}")
        small = page.evaluate(TOUCH_JS)
        for item in small:
            warnings.append(f"{width}px/{name}: 触控目标偏小 {item['w']}x{item['h']} {item['cls'] or item['tag']} '{item['text']}'")
        if width == 320 and name in ("mole", "buffer", "media", "settings"):
            page.screenshot(path=str(out_dir / f"{width}-{name}.png"), full_page=False)

    # ---- 溶液配制（模式 B）布局 ----
    page.locator(".tab-item[data-index='0']").click()
    page.locator(".mole-mode-tab[data-mode='B']").click()
    page.wait_for_timeout(120)
    info = page.evaluate(OVERFLOW_JS)
    if info["docScroll"] > info["client"] + 1:
        errors.append(f"{width}px/prep: 页面横向滚动 {info['docScroll']} > {info['client']}")
    for bad in info["bad"]:
        errors.append(f"{width}px/prep: 元素越界 {bad}")
    if width == 320:
        page.locator("#compound-select-row").click()
        page.wait_for_timeout(120)
        page.locator("#picker-list .picker-item").filter(has_text="氯化钠").first.click()
        page.wait_for_timeout(120)
        info = page.evaluate(OVERFLOW_JS)
        if info["docScroll"] > info["client"] + 1 or info["bad"]:
            errors.append(f"{width}px/prep-selected: 越界 {info}")
        page.screenshot(path=str(out_dir / f"{width}-prep.png"), full_page=False)

    # ---- 功能检查：混合 ----
    page.locator(".tab-item[data-index='1']").click()
    page.fill("#mix-c1", "10")
    page.fill("#mix-c2", "0")
    page.fill("#mix-c3", "2")
    page.fill("#mix-v3", "100")
    page.wait_for_timeout(120)
    verify_text = page.locator("#mix-verify").inner_text()
    if "物料衡算通过" not in verify_text or "相对误差" not in verify_text:
        errors.append(f"{width}px: 混合结果未显示真实物料衡算: {verify_text!r}")
    if "verify-pass" not in (page.locator("#mix-verify").get_attribute("class") or ""):
        errors.append(f"{width}px: 混合校验未标记通过样式")

    # ---- 功能检查：不支持的缓冲对 ----
    page.locator(".tab-item[data-index='2']").click()
    page.locator("#buffer-select-row").click()
    page.wait_for_timeout(100)
    page.locator("#picker-list .picker-item").filter(has_text="柠檬酸盐 (pKa2)").click()
    page.fill("#buffer-totalConc", "0.1")
    page.fill("#buffer-vol", "100")
    page.fill("#buffer-targetPh", "5")
    page.wait_for_timeout(120)
    if not page.locator("#buffer-error").is_visible():
        errors.append(f"{width}px: 柠檬酸盐未显示不支持提示")
    elif "不提供加液体积" not in page.locator("#buffer-error").inner_text():
        errors.append(f"{width}px: 柠檬酸盐提示文案异常")
    if page.locator("#buffer-result-area").is_visible():
        errors.append(f"{width}px: 柠檬酸盐仍显示了加液结果")

    # ---- 功能检查：支持的缓冲对 + 近似密度 ----
    page.locator("#buffer-select-row").click()
    page.wait_for_timeout(100)
    page.locator("#picker-list .picker-item").filter(has_text="醋酸/醋酸钠").first.click()
    page.fill("#buffer-totalConc", "0.1")
    page.fill("#buffer-vol", "100")
    page.fill("#buffer-targetPh", "4")
    page.wait_for_timeout(120)
    if not page.locator("#buffer-result-area").is_visible():
        errors.append(f"{width}px: 醋酸体系未显示结果")
    caveat = page.locator("#buffer-result-area .result-caveat").inner_text()
    if "pH 计实测" not in caveat:
        errors.append(f"{width}px: 缓冲液结果区缺少固定风险提示: {caveat!r}")
    if page.get_by_text("最终定容体积", exact=True).count() == 0:
        errors.append(f"{width}px: 缓冲液体积字段未标明最终定容体积")
    page.locator("#buffer-regulator-unit").click()
    page.fill("#buffer-regulatorConc", "37")
    page.wait_for_timeout(150)
    note = page.locator("#buffer-density-note").inner_text()
    if "近似" not in note:
        errors.append(f"{width}px: 37% HCl 未标注密度近似: {note!r}")
    if not page.locator("#br-vol").inner_text().startswith("≈"):
        errors.append(f"{width}px: 近似密度结果未加 ≈ 标记")

    # ---- 功能检查：培养基与抗生素 ----
    page.locator(".tab-item[data-index='3']").click()
    page.wait_for_timeout(150)
    rows = page.locator("#medium-components .result-row").count()
    if rows != 3:
        errors.append(f"{width}px: LB 100 mL 液体配方应有 3 行，实际 {rows}")
    if "1 g" not in page.locator("#medium-components .result-row").first.inner_text():
        errors.append(f"{width}px: LB 100 mL 胰蛋白胨应为 1 g")
    page.locator("#medium-state .quick-chip[data-value='solid']").click()
    page.wait_for_timeout(150)
    if page.locator("#medium-components .result-row").count() != 4:
        errors.append(f"{width}px: 固体培养基未加入琼脂")
    page.locator(".media-mode-tab[data-mode='antibiotic']").click()
    page.wait_for_timeout(150)
    if "1 g" not in page.locator("#ab-mass").inner_text():
        errors.append(f"{width}px: 氨苄储备液称量应为 1 g")
    if "μL" not in page.locator("#ab-add").inner_text():
        errors.append(f"{width}px: 氨苄加入量应以 μL 显示")

    # ---- 功能检查：自定义试剂 XSS ----
    payload = '<img src=x onerror="window.__xss=1">'
    page.locator(".tab-item[data-index='4']").click()
    page.fill("#reagent-name-input", payload)
    page.fill("#reagent-mass-input", "100")
    page.locator("#reagent-add-btn").click()
    page.wait_for_timeout(150)
    if page.evaluate("window.__xss") is not None:
        errors.append(f"{width}px: 自定义试剂触发 XSS")
    if page.locator("#reagent-custom-list img").count() != 0:
        errors.append(f"{width}px: 自定义试剂生成了 img 元素")
    if payload not in page.locator("#reagent-custom-list").inner_text():
        errors.append(f"{width}px: 自定义试剂名称未按文本显示")

    # ---- 功能检查：导出/导入（只在 390px 跑一次）----
    if width == 390:
        page.locator(".tab-item[data-index='5']").click()
        page.wait_for_timeout(120)
        try:
            with page.expect_download(timeout=5000) as dl_info:
                page.locator("#settings-export").click()
            download = dl_info.value
            exported_path = download.path()
            exported = json.loads(Path(exported_path).read_text(encoding="utf-8"))
            if exported.get("app") != "SoluCalc" or exported.get("version") != 1:
                errors.append(f"{width}px: 导出文件结构异常: {exported.get('app')}/{exported.get('version')}")
            page.set_input_files("#settings-import-file", str(exported_path))
            page.wait_for_timeout(300)
            if not page.locator("#modal-confirm").is_visible():
                errors.append(f"{width}px: 导入未弹出覆盖确认")
            else:
                page.locator("#modal-confirm").click()
                page.wait_for_timeout(300)
                toast = page.locator("#toast").inner_text()
                if "已导入" not in toast:
                    errors.append(f"{width}px: 导入后未提示成功: {toast!r}")
        except Exception as exc:
            errors.append(f"{width}px: 导出/导入异常: {exc}")

    # 清理自定义试剂，避免污染下一次检查
    page.evaluate("localStorage.removeItem('custom_reagents')")

    if page_errors:
        errors.extend([f"{width}px: " + e for e in page_errors])

    context.close()
    return errors, warnings


def check_storage_denied(browser, url, width):
    errors = []
    context = browser.new_context(
        viewport={"width": width, "height": 740},
        device_scale_factor=2,
        is_mobile=True,
        has_touch=True,
    )
    context.add_init_script("""
      (() => {
        try {
          Object.defineProperty(window, 'localStorage', {
            configurable: true,
            get() { throw new DOMException('denied', 'SecurityError'); }
          });
        } catch (e) {
          window.__ls_override_failed = true;
        }
      })();
    """)
    page = context.new_page()
    page.goto(url, wait_until="load")
    page.wait_for_timeout(900)
    if page.evaluate("window.__ls_override_failed"):
        context.close()
        return None
    page.locator(".tab-item[data-index='1']").click()
    page.fill("#mix-c1", "10")
    page.fill("#mix-c2", "0")
    page.fill("#mix-c3", "2")
    page.fill("#mix-v3", "100")
    page.wait_for_timeout(150)
    if not page.locator("#mix-result-area").is_visible():
        errors.append(f"{width}px: localStorage 不可用时混合计算不可用")
    page.locator(".tab-item[data-index='5']").click()
    page.wait_for_timeout(120)
    status = page.locator("#storage-status").inner_text()
    if "禁用" not in status:
        errors.append(f"{width}px: localStorage 不可用时设置页未提示")
    context.close()
    return errors


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=str(ARTIFACTS))
    args = parser.parse_args()

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    if not HTML_NAME:
        print("ERROR: 找不到 SoluCalc.html 或 index.html")
        return 1

    browser_path = find_browser()
    if not browser_path:
        print("SKIP: 未找到 Chromium/Edge。可设置 PLAYWRIGHT_CHROMIUM_EXECUTABLE。")
        return 0

    httpd, url = start_server(ROOT, HTML_NAME)
    all_errors = []
    all_warnings = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=browser_path, headless=True)
            print(f"Browser: {browser_path}")
            print(f"URL: {url}")
            for width in (320, 360, 390, 430):
                errs, warns = check_width(browser, url, width, out_dir)
                all_errors.extend(errs)
                all_warnings.extend(warns)
                print(f"[{width}px] errors={len(errs)} warnings={len(warns)}")

            storage_errors = check_storage_denied(browser, url, 390)
            if storage_errors is None:
                print("[390px] localStorage 降级：无法覆盖 localStorage，已跳过")
            else:
                all_errors.extend(storage_errors)
                print(f"[390px] localStorage 降级 errors={len(storage_errors)}")

            browser.close()
    finally:
        httpd.shutdown()

    if all_warnings:
        print("\n触控尺寸提示（<44px 高或 <24px 宽，不一定都是必须修正的主操作）：")
        for w in all_warnings[:30]:
            print("  - " + w)

    if all_errors:
        print("\nFAILED:")
        for e in all_errors:
            print("  - " + e)
        return 1

    if all_warnings:
        print(f"\nPASS with {len(all_warnings)} touch-size warnings（见上；未作为硬失败）。")
        print("320/360/390/430px 无横向溢出，核心交互正常（Chromium），但存在上述触控尺寸提示。")
    else:
        print("\nPASS: 320/360/390/430px 无横向溢出，核心交互正常；本脚本检查的触控目标均 ≥44px（Chromium）。")
    print("未验证：iOS Safari、Android 真机软键盘、iOS 安全区、系统字体放大、真实触控手感。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
