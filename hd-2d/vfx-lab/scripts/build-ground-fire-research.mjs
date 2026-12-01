import {readFile,writeFile,stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve(import.meta.dirname,'..'),dir=resolve(root,'results/round-012');
const read=async p=>JSON.parse(await readFile(resolve(root,p),'utf8'));
const [evidence,baseline,review]=await Promise.all([read('results/round-012/evidence.json'),read('results/round-011/evidence.json'),read('results/round-012/review.json')]);
const fire=evidence.entries.find(x=>x.id==='fire-orb'),old=baseline.entries.find(x=>x.id==='fire-orb');
const shot=(entry,t)=>{const x=entry.motionSamples.find(s=>s.time===t);assert.ok(x,`missing ${t}`);return x;};
assert.equal(fire.motionSamples.length,25);assert.equal(fire.peakTime,.94);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fig=(path,label,detail=false)=>`<figure><a href="${esc(path)}">${detail?`<svg class="detail" viewBox="55 100 155 155" role="img" aria-label="${esc(label)}"><image href="${esc(path)}" width="560" height="350"/></svg>`:`<img src="${esc(path)}" alt="${esc(label)}" loading="lazy">`}</a><figcaption>${esc(label)}</figcaption></figure>`;
const css=(await readFile(resolve(root,'results/round-011/index.html'),'utf8')).match(/<style>([\s\S]+?)<\/style>/)[1];
const times=[.625,.68,.8,.94,1.25,1.55],frames=times.map(time=>({time,before:'../round-011/'+shot(old,time).file,after:shot(fire,time).file}));
const rejected=(review.rejected??[]).map(x=>`<h3>${esc(x.title)}</h3><p>${esc(x.reason)}</p><div class="pair">${(x.images??[]).map(y=>fig(y.file,y.label)).join('')}</div>`).join('');
const html=`<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>足元から、二重の炎で包む — 魔法VFX研究 第12版</title><style>${css}button[aria-pressed="true"]{border-color:#ffad54;background:#392617;color:#fff3dc}</style><main>
<header><p class="eyebrow">TENSEI MAGIC LAB / TWO SPHERES / ROUND 012</p><h1>足元から、二重の炎で包む。</h1><p class="lead">${esc(review.summary)}</p><p><a class="button" href="viewer.html#fire-orb">この版を3Dで再生</a> · <a href="../../index.html#fire-orb">最新カタログ</a> · <a href="../round-011/index.html">前回の演出</a></p><div class="hero">${fig(shot(fire,.2).file,'集束から、小さな火球を生成 / 0.20秒')}${fig(shot(fire,.94).file,'足元から全身を包む二重の炎 / 0.94秒')}</div></header>
<section><h2>集中から、そのまま火球へ</h2><p>${esc(review.formation)}</p><div class="pair">${fig('../round-011/'+shot(old,.2).file,'前回：上向きの種火 / 0.20秒',true)}${fig(shot(fire,.2).file,'今回：小さな火球を生成 / 0.20秒',true)}</div><p class="small">同じ画像の手元を拡大しています。クリックすると全景を開きます。</p></section>
<section><h2>着弾後は、二つの球面だけ</h2><p>${esc(review.structure)}</p><p>${esc(review.ignition)}</p><p>${esc(review.flow)}</p></section>
<section><h2>足元から全身へ、同じ時刻で比較する</h2><div class="controls">${times.map(t=>`<button data-time="${t}" aria-pressed="${t===.94}">${t.toFixed(t===.625?3:2)}秒</button>`).join('')}</div><div class="pair" id="ground-study">${fig('../round-011/'+shot(old,.94).file,'前回 / 0.94秒')}${fig(shot(fire,.94).file,'今回 / 0.94秒')}</div><p class="small">静止画の比較です。燃え上がる速度と二重の流れは3D再生で確認してください。</p></section>
<section><h2>側面から、包む範囲を見る</h2><div class="pair">${fig('../round-011/'+old.sideCapture.file,'前回 / Side / 1.25秒')}${fig(fire.sideCapture.file,'今回 / Side / 1.25秒')}</div></section>
${rejected?`<details><summary>途中の候補と修正</summary>${rejected}</details>`:''}
<section><h2>検証と残る差</h2><p>${esc(review.observation)}</p><p>${esc(review.validation)}</p><p class="notice">${esc(review.limits)}</p><p><a href="other-recipes-checks.json">二つの球面・飛翔と他15種の検査</a> · <a href="archive-checks.json">252画像・再現性・復元</a> · <a href="native-controls.json">実ブラウザでの確認</a> · <a href="decision.json">採否</a> · <a href="source/README.md">保存した描画ソース</a> · <a href="../round-012-plan.json">着手前の計画</a></p></section>
<details><summary>全25時刻と検証記録</summary><div class="frames">${fire.motionSamples.map(s=>fig(s.file,`${s.time.toFixed(3)}秒 / ${s.label}`)).join('')}</div><pre>${esc(JSON.stringify(review.checks,null,2))}</pre></details><footer>利用者の指定に基づき、着弾後の表現を二つの球面へ絞った独自のプロシージャル実験です。</footer></main><script>
const frames=${JSON.stringify(frames)};const host=document.querySelector('#ground-study');for(const b of document.querySelectorAll('[data-time]'))b.onclick=()=>{const s=frames.find(s=>s.time===Number(b.dataset.time));for(let i=0;i<2;i++){const f=host.children[i],file=i?s.after:s.before,label=(i?'今回':'前回')+' / '+s.time.toFixed(s.time===.625?3:2)+'秒';f.querySelector('a').href=file;f.querySelector('img').src=file;f.querySelector('img').alt=label;f.querySelector('figcaption').textContent=label;}for(const x of document.querySelectorAll('[data-time]'))x.setAttribute('aria-pressed',String(x===b));};
</script></html>`;
for(const m of html.matchAll(/(?:href|src)="([^"#]+)(?:#[^"]*)?"/g)){if(/^(https?:|data:)/.test(m[1])||m[1]==='archive-checks.json')continue;await stat(resolve(dir,m[1]));}
await writeFile(resolve(dir,'index.html'),html);console.log('round-012: 25 fire times, six same-time burn comparisons and Side');
