import asyncio
from pathlib import Path
from playwright.async_api import async_playwright
ROOT=Path(__file__).resolve().parents[2]
SC=Path(__file__).resolve().parent
OUT=SC/'shots'
OUT.mkdir(parents=True, exist_ok=True)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch()
        fails=[]
        for vn,(w,h) in {'mobile':(390,844),'desktop':(1366,800)}.items():
            for theme,lang in [('light','ar'),('dark','ar'),('light','en'),('dark','en')]:
                ctx=await b.new_context(viewport={'width':w,'height':h})
                pg=await ctx.new_page(); errs=[]
                pg.on('pageerror',lambda e:errs.append(str(e)))
                await pg.route('**/*supabase-js*',lambda r:r.fulfill(status=200,content_type='application/javascript',body=(SC/'stub_net.js').read_text(encoding='utf-8')))
                await pg.add_init_script(f"localStorage.setItem('el_lithy_theme_last','{theme}');localStorage.setItem('el_lithy_locale_guest','{lang}');localStorage.setItem('el_lithy_locale_last','{lang}');")
                await pg.goto('http://localhost:8765/index.html',wait_until='domcontentloaded'); await pg.wait_for_timeout(1500)
                await pg.evaluate("document.body.removeAttribute('data-mode')")
                fab=await pg.evaluate("document.getElementById('thNetFab')?.classList.contains('on')")
                if not fab: fails.append((vn,theme,lang,'fab hidden'))
                await pg.evaluate("TeamhubNetwork.open()")
                await pg.fill('#thNetQ','mo'); await pg.wait_for_timeout(450)
                hint=await pg.inner_text('#thNetHint')
                await pg.fill('#thNetQ','moh'); await pg.wait_for_timeout(600)
                n1=await pg.evaluate("document.querySelectorAll('#thNetList .thn-card').length")
                more=await pg.evaluate("getComputedStyle(document.getElementById('thNetMore')).display")
                if n1!=20 or more=='none': fails.append((vn,theme,lang,'pagination',n1,more))
                await pg.click('#thNetMore'); await pg.wait_for_timeout(300)
                n2=await pg.evaluate("document.querySelectorAll('#thNetList .thn-card').length")
                if n2!=27: fails.append((vn,theme,lang,'page2',n2))
                await pg.screenshot(path=str(OUT/f'net_search_{vn}_{theme}_{lang}.png'))
                await pg.click('#thNetList .thn-card'); await pg.wait_for_timeout(100)
                await pg.screenshot(path=str(OUT/f'net_detail_{vn}_{theme}_{lang}.png')) if (vn=='mobile' and lang=='en') else None
                blocked_user=await pg.locator('#thNetBody .thn-hint').first.inner_text()
                await pg.click('#thNetBlock'); await pg.wait_for_timeout(150)
                block_status=await pg.inner_text('#thNetBlockStatus')
                if not block_status: fails.append((vn,theme,lang,'block status empty'))
                await pg.click('#thNetBack'); await pg.wait_for_timeout(250)
                search_after_block=await pg.inner_text('#thNetList')
                if blocked_user.strip() in [line.strip() for line in search_after_block.splitlines()]: fails.append((vn,theme,lang,'blocked account still in search'))
                await pg.click('#thNetTabM'); await pg.wait_for_timeout(300)
                blocked_list=await pg.inner_text('#thBlockedList')
                if blocked_user.strip('@') not in blocked_list: fails.append((vn,theme,lang,'blocked account missing from management list'))
                await pg.click('#thBlockedList .thn-btn'); await pg.wait_for_timeout(150)
                unblocked_list=await pg.inner_text('#thBlockedList')
                if 'No blocked accounts' not in unblocked_list and 'لا توجد حسابات محظورة' not in unblocked_list: fails.append((vn,theme,lang,'unblock did not clear list'))
                await pg.fill('#thHeadline','Sales lead'); await pg.check('#thDisc'); await pg.click('#thSave'); await pg.wait_for_timeout(200)
                st=await pg.inner_text('#thSaveStatus')
                if not st: fails.append((vn,theme,lang,'save status empty'))
                ov=await pg.evaluate("document.documentElement.scrollWidth<=innerWidth")
                if not ov: fails.append((vn,theme,lang,'horizontal overflow'))
                await pg.screenshot(path=str(OUT/f'net_me_{vn}_{theme}_{lang}.png'))
                await pg.keyboard.press('Escape')
                closed=await pg.evaluate("!document.getElementById('thNetOverlay').classList.contains('open')")
                if not closed: fails.append((vn,theme,lang,'esc'))
                rp=await pg.evaluate("window.__rpc.filter(x=>x[1].p_query.length<3).length")
                if rp: fails.append((vn,theme,lang,'rpc called for short query'))
                if errs: fails.append((vn,theme,lang,'pageerror',errs[:2]))
                print(vn,theme,lang,'hint:',hint,'| saved:',st)
                await ctx.close()
        print('FAILS:',fails); await b.close()
asyncio.run(main())
