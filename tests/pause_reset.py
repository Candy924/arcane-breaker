import asyncio, json
from playwright.async_api import async_playwright

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome", headless=True, args=[
            "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-sandbox"
        ])
        page = await browser.new_page(viewport={"width": 1280, "height": 720})
        page.set_default_timeout(60000)
        logs = []
        page.on("console", lambda m: logs.append(f"[{m.type}] {m.text}"))
        page.on("pageerror", lambda e: logs.append(f"[error] {e}"))
        await page.goto("http://127.0.0.1:4173/", wait_until="load")
        await page.wait_for_function("window.__game && window.__game.ready === true", timeout=45000)
        await page.click("#start-btn")
        await page.wait_for_timeout(700)
        state1 = await page.evaluate("() => ({locked: !!document.pointerLockElement, paused: window.__game.state.paused, pauseCls: document.getElementById('pause').className})")
        await page.evaluate("() => document.exitPointerLock()")
        await page.wait_for_timeout(600)
        state2 = await page.evaluate("() => ({locked: !!document.pointerLockElement, paused: window.__game.state.paused, pauseCls: document.getElementById('pause').className})")
        print("pre-resume", json.dumps(state2, ensure_ascii=False))
        await page.click("#resume-btn")
        await page.wait_for_timeout(700)
        state3 = await page.evaluate("() => ({locked: !!document.pointerLockElement, paused: window.__game.state.paused, pauseCls: document.getElementById('pause').className})")
        # reset
        await page.keyboard.press("KeyR")
        await page.wait_for_timeout(400)
        state4 = await page.evaluate("() => ({stats: window.__game.stats(), toast: document.getElementById('toast').textContent, pos: window.__game.player.pos.toArray()})")
        print(json.dumps({"start": state1, "escape": state2, "resume": state3, "reset": state4}, ensure_ascii=False, indent=2))
        for line in logs[-12:]:
            print(line)
        await browser.close()

asyncio.run(main())
