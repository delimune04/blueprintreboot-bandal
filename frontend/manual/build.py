"""LabVium 사용 안내서 PDF를 만든다.  python3 build.py  → ../public/help/LabVium_User_Guide_KO.pdf
필요: playwright(Chromium). 화면 그림은 shots/*.jpg (샘플 공간에서 1280x800으로 찍어 1600px로 저장)."""
import asyncio, pathlib
from playwright.async_api import async_playwright
here = pathlib.Path(__file__).resolve().parent
out = here.parent / "public" / "help" / "LabVium_User_Guide_KO.pdf"
FOOT = '<div style="width:100%;padding:0 18mm;font-family:sans-serif;font-size:7.5pt;color:#8a8e98;display:flex;justify-content:space-between"><span>LabVium 사용 안내서</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page()
        await pg.goto(here.joinpath("manual.html").as_uri(), wait_until="networkidle")
        await pg.evaluate("document.fonts.ready")
        await pg.pdf(path=str(out), format="A4", print_background=True, display_header_footer=True,
                     header_template="<span></span>", footer_template=FOOT, prefer_css_page_size=True)
        await b.close()
    print(out, out.stat().st_size // 1024, "KB")
asyncio.run(main())
