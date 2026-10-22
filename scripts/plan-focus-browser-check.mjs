import assert from 'node:assert/strict';

export async function checkPlanEditorFocus(browser,browserName){
  const context=await browser.newContext();
  try{
    const page=await context.newPage();
    await page.goto('http://127.0.0.1:4178/admin?view=billing');
    const card=page.locator('.plan-card').filter({has:page.getByRole('heading',{name:'Starter',exact:true})});
    const edit=card.getByRole('button',{name:'Edit plan',exact:true});
    const create=page.getByRole('button',{name:'Create plan',exact:true});
    // WebKit may dispatch a mouse click without focusing its button. Preserve
    // that condition explicitly, independent of the host's focus preferences.
    async function openWithoutFocus(button){
      await page.getByLabel('Search companies',{exact:true}).focus();
      assert.equal(await button.evaluate(el=>el===document.activeElement),false);
      await button.dispatchEvent('click');
    }
    async function restored(button){
      await page.waitForFunction(()=>!document.querySelector('.billing-dialog[open]'));
      await page.waitForFunction(()=>document.activeElement?.tagName==='BUTTON');
      assert.equal(await button.evaluate(el=>el===document.activeElement),true,'Plan editor must restore the actual opening button');
    }
    await openWithoutFocus(edit);
    let editor=page.getByRole('dialog',{name:'Edit Starter',exact:true});
    await editor.waitFor();
    await page.keyboard.press('Escape');
    await restored(edit);
    await openWithoutFocus(edit);
    await editor.getByLabel('Plan name',{exact:true}).fill('Starter focus review');
    await editor.getByRole('button',{name:'Close plan editor',exact:true}).click();
    await editor.getByRole('button',{name:'Discard changes',exact:true}).click();
    await restored(edit);
    await openWithoutFocus(create);
    editor=page.getByRole('dialog',{name:'Create subscription plan',exact:true});
    await editor.waitFor();await page.keyboard.press('Escape');await restored(create);
    await openWithoutFocus(edit);
    editor=page.getByRole('dialog',{name:'Edit Starter',exact:true});
    await editor.getByRole('button',{name:'Review plan changes',exact:true}).click();
    await editor.getByRole('button',{name:'Confirm and save plan',exact:true}).click();
    await restored(edit);
    console.log(`${browserName}: plan focus restored after Escape, discard, create cancellation and save, even when the opening button was not focused.`);
  }finally{await context.close();}
}
