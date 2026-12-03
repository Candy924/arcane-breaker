import asyncio, json
from playwright.async_api import async_playwright

async def main():
    errors = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome", headless=True, args=[
            "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-sandbox"
        ])
        page = await browser.new_page(viewport={"width": 1024, "height": 640})
        page.set_default_timeout(60000)
        page.on("console", lambda m: errors.append(f"[{m.type}] {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
        await page.goto("http://127.0.0.1:4173/", wait_until="load")
        await page.wait_for_function("window.__game && window.__game.ready === true", timeout=45000)
        await page.click("#start-btn")
        await page.wait_for_timeout(500)
        data = await page.evaluate("""() => {
            const a = window.__game.audio;
            const state = a.ctx ? a.ctx.state : 'none';
            a.whoosh(0.8, 'straight', 0.9);
            a.whoosh(0.4, 'arc', 0.2);
            a.cut(0.8, 40);
            a.impact(0.7);
            a.chunkImpact(0.8, 0.2);
            a.footstep(0.6);
            a.jump(); a.land(0.8);
            a.zap(); a.boom(); a.rumble(); a.menu();
            a.setMuted(true); a.setMuted(false);
            return {ready:a.ready, ctxState:state, muted:a.muted, sampleRate:a.ctx?a.ctx.sampleRate:0};
        }""")
        print(json.dumps({"audio":data,"errors":errors}, ensure_ascii=False, indent=2))
        await browser.close()

asyncio.run(main())
