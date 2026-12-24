import {mkdir} from "node:fs/promises";

export function runAgendaScenarios({test,expect,installSafeAppMocks,noHorizontalOverflow,toggleThemeFromSidebar}) {
// Calendar UI uses synthetic records only; two time zones see different "today" for the same instant.
for(const [width,timezoneId,localToday] of [[320,"Pacific/Honolulu","2028-02-28"],[390,"Pacific/Kiritimati","2028-02-29"],[1280,"Europe/Moscow","2028-02-29"]]) {
  test(`editorial calendar agenda at ${width}px has local today, actionable rows and stable paging`,async({browser,browserName},info)=>{
    const context=await browser.newContext({viewport:{width,height:844},timezoneId,hasTouch:width<600,serviceWorkers:"block",baseURL:info.project.use.baseURL});
    try{
      const page=await context.newPage();
      await page.clock.setFixedTime(new Date("2028-02-29T04:30:00Z"));
      await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
      const calendar=page.locator(".shared-plans"), summary=calendar.locator("summary");
      await summary.focus();await page.keyboard.press("Enter");
      await expect(calendar).toContainText("Пока нет планов");
      await expect(calendar.getByLabel("Месяц планов")).toHaveCount(0);
      await page.evaluate(()=>{
        const s=window.__ourWishlistTestState, add=(id,text,planned_for,category_id)=>s.emitDatabaseChange("INSERT",s.addRemoteWish({id,text,planned_for,category_id}));
        add("p1","Встретить закат у озера","2028-02-28","outdoors"); add("p2","Побывать на камерном концерте","2028-02-29","culture");
        add("p3","Приготовить вместе ужин","2028-02-29"); add("p4","Вдохнуть весну в саду","2028-03-01");
        add("april","Поехать на маяк","2028-04-04","travel");
      });
      const week=calendar.getByRole("button",{name:"Неделя",exact:true}),monthMode=calendar.getByRole("button",{name:"Месяц",exact:true});
      await expect(week).toHaveAttribute("aria-pressed","true");
      const strip=calendar.getByRole("group",{name:"Дни недели"}),days=strip.getByRole("button");
      await expect(days).toHaveCount(7);
      await expect(strip.locator('[aria-current="date"]')).toHaveAttribute("id","plan-day-"+localToday);
      await expect(strip.locator("[data-has-plan]")).toHaveCount(3);
      const weekRows=calendar.getByRole("list",{name:"Планы недели"}).getByRole("button");
      await expect(weekRows).toHaveCount(4);
      const nextPlan=calendar.getByRole("list",{name:"Ближайший план после недели"}).getByRole("button");
      await expect(nextPlan).toContainText("4 апреля · Поездки");
      await nextPlan.press("Enter");await expect(page.locator('#wishList [data-wish-id="april"]')).toBeFocused(); // This week crosses from February into March.
      await calendar.locator("#plan-day-2028-02-29").press("Enter");
      await expect(weekRows).toHaveCount(2);
      await expect(calendar.locator("#plan-day-2028-02-29")).toHaveAttribute("aria-pressed","true");
      await calendar.getByRole("button",{name:"Вся неделя"}).press("Enter");
      await expect(weekRows).toHaveCount(4);
      await expect(calendar.locator("#plan-day-2028-02-29")).toBeFocused();
      await calendar.getByRole("button",{name:"Следующая неделя"}).click();
      await expect(calendar).toContainText("На эту неделю планов нет.");
      await expect(calendar).toContainText("Укажите дату в новом или существующем желании");
      await calendar.getByRole("button",{name:"К списку желаний"}).click();
      await expect(page.locator("#wishListTitle")).toBeFocused();
      await calendar.getByRole("button",{name:"Эта неделя"}).click();
      await expect(weekRows).toHaveCount(4);
      const month=calendar.getByLabel("Месяц планов"), today=calendar.locator('time[aria-current="date"]');
      await monthMode.click();await expect(month).toHaveValue("2028-02");
      await expect(today.first()).toHaveAttribute("datetime",localToday);
      await expect(calendar.getByText("Сегодня",{exact:true}).first()).toBeVisible();
      await expect(calendar.locator('button[data-plan-id="p2"]')).toHaveAccessibleName(/Побывать на камерном концерте, 29 февраля 2028/);
      // Week and month are two views of the same place in the calendar.
      await month.selectOption("2028-04"); await week.click();
      await expect(weekRows).toHaveCount(1); await expect(weekRows.first()).toHaveAttribute("data-plan-id","april");
      await calendar.getByRole("button",{name:"Предыдущая неделя"}).click();
      await monthMode.click(); await expect(month).toHaveValue("2028-03"); // Monday is March 27.
      const back=calendar.getByRole("button",{name:"Этот месяц"});
      await back.focus();await page.keyboard.press("Enter");await expect(month).toHaveValue("2028-02");await expect(back).toBeFocused();
      for(const theme of ["light","dark"]){
        if(await page.locator("html").getAttribute("data-theme")!==theme){
          if(width<=760)await toggleThemeFromSidebar(page);else await page.locator("#themeToggle").click();
        }
        await calendar.evaluate(el=>el.scrollIntoView({block:"start",behavior:"instant"}));
        await noHorizontalOverflow(page);
        for(const target of [summary,month,back,calendar.locator("li button").first()]){
          const rect=await target.boundingBox();expect(rect.height).toBeGreaterThanOrEqual(44);expect(rect.width).toBeGreaterThanOrEqual(44);
        }
        await week.click();
        await noHorizontalOverflow(page);
        for(const target of await days.all()){const rect=await target.boundingBox();expect(rect.width).toBeGreaterThanOrEqual(44);expect(rect.height).toBeGreaterThanOrEqual(44);}
        expect(await strip.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
        if(process.env.OWL_AGENDA_SHOTS && browserName==="chromium"){
          await mkdir(process.env.OWL_AGENDA_SHOTS,{recursive:true});
          await expect(page.locator("#toast.show")).toHaveCount(0);
          const rect=await calendar.boundingBox(),edge=width===320?10:0;
          await page.screenshot({path:`${process.env.OWL_AGENDA_SHOTS}/week-${width}-${theme}.png`,clip:{x:rect.x-edge,y:rect.y,width:rect.width+2*edge,height:rect.height},animations:"disabled"});
        }
        await monthMode.click();
        if(process.env.OWL_AGENDA_SHOTS && browserName==="chromium"){
          await mkdir(process.env.OWL_AGENDA_SHOTS,{recursive:true});
          await expect(page.locator("#toast.show")).toHaveCount(0);
          await calendar.screenshot({path:`${process.env.OWL_AGENDA_SHOTS}/${width}-${theme}.png`,animations:"disabled"});
          await page.screenshot({path:`${process.env.OWL_AGENDA_SHOTS}/${width}-${theme}-screen.png`,animations:"disabled"});
        }
      }
      if(width===320){
        await page.locator("html").evaluate(el=>el.style.fontSize="200%");
        const separate=await calendar.locator("li button").first().evaluate(button=>{
          const date=button.querySelector("time").getBoundingClientRect(),title=button.querySelector("span").getBoundingClientRect();
          return date.right<=title.left;
        });
        expect(separate).toBe(true);await noHorizontalOverflow(page);
        await page.locator("html").evaluate(el=>el.style.removeProperty("font-size"));
      }
      await calendar.locator('button[data-plan-id="p3"]').focus();
      await page.evaluate(()=>{const s=window.__ourWishlistTestState,w=s.items.find(x=>x.id==="p3");w.done=true;s.emitDatabaseChange("UPDATE",w);});
      await expect(calendar.getByRole("group",{name:"Повестка месяца"})).toBeFocused();
      await page.keyboard.press("Enter");await expect(calendar).toHaveAttribute("open","");
      // A suspended WebView can miss midnight: the visible-tab event recalculates the date.
      await page.clock.setFixedTime(new Date("2028-03-10T12:00:00Z"));
      await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
      await expect(today).toHaveCount(0);
      await page.evaluate(()=>{const s=window.__ourWishlistTestState;for(let i=0;i<14;i++){const w=s.addRemoteWish({id:"next"+String(i).padStart(2,"0"),text:"Долгая прогулка вдоль берега "+i,planned_for:"2028-03-02"});s.emitDatabaseChange("INSERT",w);}});
      await month.selectOption("2028-03");const rows=calendar.locator("li button");await expect(rows).toHaveCount(12);
      await calendar.getByRole("button",{name:/Показать ещё/}).press("Enter");
      await expect(rows).toHaveCount(15);await expect(rows.nth(12)).toBeFocused();
      await rows.nth(12).press("Enter");await expect(page.locator('#wishList [data-wish-id="next11"]')).toBeFocused();
    } finally {await context.close();}
  });
}
}
