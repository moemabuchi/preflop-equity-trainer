// Preflop Equity Trainer — no build step required.
const SUITS = ["s", "h", "d", "c"];
const RANKS = ["2","3","4","5","6","7","8","9","T","J","Q","K","A"];
const SUIT_SYMBOL = {s:"♠", h:"♥", d:"♦", c:"♣"};
const RANK_VALUE = Object.fromEntries(RANKS.map((r,i)=>[r,i+2]));
const STORAGE_KEY = "preflop-equity-trainer-v1";
const TRIALS = 18000; // ~95% margin of error below 1 percentage point in the worst case.

let current = null;
let questionCount = 0;
let hintCount = 0;
let answered = false;
let stats = loadStats();

const $ = id => document.getElementById(id);
const randomInt = n => Math.floor(Math.random()*n);
const cardId = c => c.r + c.s;
const freshDeck = () => SUITS.flatMap(s=>RANKS.map(r=>({r,s})));
function shuffle(a) {
  for(let i=a.length-1;i>0;i--){const j=randomInt(i+1);[a[i],a[j]]=[a[j],a[i]];}
  return a;
}
function drawHand(deck){return [deck.pop(),deck.pop()];}
function handLabel(hand){return hand.map(c=>c.r+c.s).join(" ");}

function chooseMatchup(level) {
  // Beginner emphasizes recognizable, relatively clear preflop matchups.
  // Advanced uses closer and more texture-sensitive hand types more often.
  for(let attempt=0;attempt<300;attempt++){
    const deck=shuffle(freshDeck());
    let hero, villain;
    if(level==="beginner" && Math.random()<0.75){
      const pairRank = 8 + randomInt(6); // T through A
      const pairCards = deck.filter(c=>RANK_VALUE[c.r]===pairRank);
      hero = [pairCards[0],pairCards[1]];
      const used = new Set(hero.map(cardId));
      const rest = deck.filter(c=>!used.has(cardId(c)));
      villain = drawHand(rest);
      if(villain[0].r===villain[1].r) continue;
      if(Math.max(...villain.map(c=>RANK_VALUE[c.r])) >= pairRank) continue;
    } else if(level==="advanced" && Math.random()<0.75){
      const type=randomInt(3);
      if(type===0){ // pair vs pair
        const ranks=shuffle(RANKS.slice(2));
        const r1=ranks[0], r2=ranks[1];
        hero=deck.filter(c=>c.r===r1).slice(0,2);
        villain=deck.filter(c=>c.r===r2).slice(0,2);
      } else if(type===1){ // suited connector vs two high cards
        const suited=deck.filter(c=>c.s===deck[0].s);
        const start=2+randomInt(10);
        hero=[{r:RANKS[start-2],s:SUITS[0]},{r:RANKS[start-1],s:SUITS[0]}];
        villain=drawHand(deck.filter(c=>!hero.some(h=>cardId(h)===cardId(c))));
      } else {
        hero=drawHand(deck); villain=drawHand(deck.filter(c=>!hero.some(h=>cardId(h)===cardId(c))));
      }
    } else {
      hero=drawHand(deck);
      villain=drawHand(deck.filter(c=>!hero.some(h=>cardId(h)===cardId(c))));
    }
    if(hero?.length===2 && villain?.length===2 &&
       new Set([...hero,...villain].map(cardId)).size===4) return {hero,villain};
  }
  const d=shuffle(freshDeck()); return {hero:drawHand(d),villain:drawHand(d)};
}

function straightHigh(ranks){
  const u=[...new Set(ranks)].sort((a,b)=>b-a);
  if(u.includes(14)) u.push(1);
  for(let i=0;i<=u.length-5;i++){
    if(u[i]-u[i+4]===4) return u[i];
  }
  return 0;
}
function encode(cat, vals){
  let n=cat;
  for(let i=0;i<5;i++) n=n*15+(vals[i]||0);
  return n;
}
// Direct 7-card evaluator; returns a comparable integer (larger is stronger).
function evaluate7(cards){
  const counts=Array(15).fill(0), bySuit={s:[],h:[],d:[],c:[]};
  for(const c of cards){const r=RANK_VALUE[c.r];counts[r]++;bySuit[c.s].push(r);}
  const ranks=[];
  for(let r=14;r>=2;r--) for(let k=0;k<counts[r];k++) ranks.push(r);
  const flushSuit=SUITS.find(s=>bySuit[s].length>=5);
  if(flushSuit){
    const sf=straightHigh(bySuit[flushSuit]);
    if(sf) return encode(8,[sf]);
  }
  const quads=[], trips=[], pairs=[];
  for(let r=14;r>=2;r--){
    if(counts[r]===4) quads.push(r);
    else if(counts[r]===3) trips.push(r);
    else if(counts[r]===2) pairs.push(r);
  }
  if(quads.length) return encode(7,[quads[0],...ranks.filter(r=>r!==quads[0]).slice(0,1)]);
  if(trips.length && (pairs.length || trips.length>1)){
    const pairRank=pairs[0] || trips[1];
    return encode(6,[trips[0],pairRank]);
  }
  if(flushSuit) return encode(5,bySuit[flushSuit].sort((a,b)=>b-a).slice(0,5));
  const st=straightHigh(ranks);
  if(st) return encode(4,[st]);
  if(trips.length) return encode(3,[trips[0],...ranks.filter(r=>r!==trips[0]).slice(0,2)]);
  if(pairs.length>=2) return encode(2,[pairs[0],pairs[1],...ranks.filter(r=>r!==pairs[0]&&r!==pairs[1]).slice(0,1)]);
  if(pairs.length===1) return encode(1,[pairs[0],...ranks.filter(r=>r!==pairs[0]).slice(0,3)]);
  return encode(0,ranks.slice(0,5));
}
function equityMonteCarlo(hero,villain,trials=TRIALS){
  const used=new Set([...hero,...villain].map(cardId));
  const remaining=freshDeck().filter(c=>!used.has(cardId(c)));
  let wins=0,ties=0,losses=0,heroStraight=0,villainStraight=0;
  let heroFlush=0,villainFlush=0;
  for(let t=0;t<trials;t++){
    const a=remaining.slice();
    for(let i=0;i<5;i++){const j=i+randomInt(a.length-i);[a[i],a[j]]=[a[j],a[i]];}
    const board=a.slice(0,5);
    const hCards=[...hero,...board],vCards=[...villain,...board];
    const h=evaluate7(hCards),v=evaluate7(vCards);
    if(h>v) wins++; else if(h===v) ties++; else losses++;
    if(straightHigh(hCards.map(c=>RANK_VALUE[c.r]))>0) heroStraight++;
    if(straightHigh(vCards.map(c=>RANK_VALUE[c.r]))>0) villainStraight++;
    if(hero[0].s===hero[1].s && board.filter(c=>c.s===hero[0].s).length>=3) heroFlush++;
    if(villain[0].s===villain[1].s && board.filter(c=>c.s===villain[0].s).length>=3) villainFlush++;
  }
  return {wins,ties,losses,trials,equity:(wins+ties/2)/trials*100,
    heroStraight:heroStraight/trials*100,villainStraight:villainStraight/trials*100,
    heroFlush:heroFlush/trials*100,villainFlush:villainFlush/trials*100};
}
function choose(n,k){
  if(k<0||k>n)return 0;
  let out=1;for(let i=1;i<=k;i++)out=out*(n-i+1)/i;return out;
}
function eventAtLeastOne(total,successes,draws){
  if(successes<=0)return 0;
  return (1-choose(total-successes,draws)/choose(total,draws))*100;
}
function handAnalysis(hero,villain,result){
  const items=[];
  const pairH=hero[0].r===hero[1].r, pairV=villain[0].r===villain[1].r;
  const highH=hero.map(c=>RANK_VALUE[c.r]).sort((a,b)=>b-a);
  const highV=villain.map(c=>RANK_VALUE[c.r]).sort((a,b)=>b-a);
  if(pairH||pairV){
    const side=pairH?"HERO":"VILLAIN", hand=pairH?hero:villain, other=pairH?villain:hero;
    const rank=RANK_VALUE[hand[0].r];
    items.push({side,title:"ポケットペア",body:`${hand[0].r}${hand[1].r}は最初からワンペア。相手がペアを作らない限り、基本的にこのペアが勝ち筋になる。`});
    const outs=other.reduce((n,c)=>n+(RANK_VALUE[c.r]>rank?1:0),0);
    if(outs){
      const remainingOuts=other.reduce((n,c)=>n+(RANK_VALUE[c.r]>rank?Math.max(0,4-[...hero,...villain].filter(x=>x.r===c.r).length):0),0);
      const pct=eventAtLeastOne(48,remainingOuts,5);
      items.push({side:side==="HERO"?"VILLAIN":"HERO",title:"オーバーカード",body:`相手のペアを上回るランクが出る確率：約${pct.toFixed(0)}%。逆転の主なルート。ただし、出ても必ず勝つわけではない。`});
    }
    const pairRemaining=4-[...hero,...villain].filter(c=>c.r===hand[0].r).length;
    const setPct=eventAtLeastOne(48,pairRemaining,5);
    items.push({side,title:"セット",body:`${hand[0].r}がボードに1枚以上出る確率：約${setPct.toFixed(0)}%。ペアを強いセットに発展させるルート。`});
  } else {
    const sameHigh=highH[0]===highV[0];
    if(sameHigh){
      const kicker=highH[1]===highV[1]?"両者のキッカーも同じ":"キッカーの高い側が、同じトップペア同士で優位になりやすい";
      items.push({side:highH[1]===highV[1]?"EVEN":(highH[1]>highV[1]?"HERO":"VILLAIN"),title:"キッカー",body:`両者とも同じトップカード。${kicker}。`});
    } else {
      const hOver=highH.filter(r=>r>Math.max(...highV)).length;
      const vOver=highV.filter(r=>r>Math.max(...highH)).length;
      if(hOver||vOver){
        const heroHigher=highH[0]>highV[0];
        const highCards=heroHigher?hero:villain;
        const lower=heroHigher?villain:hero;
        const outs=highCards.reduce((n,c)=>n+(RANK_VALUE[c.r]>Math.max(...lower.map(x=>RANK_VALUE[x.r]))?Math.max(0,4-[...hero,...villain].filter(x=>x.r===c.r).length):0),0);
        const pct=eventAtLeastOne(48,outs,5);
        items.push({side:heroHigher?"HERO":"VILLAIN",title:"オーバーカード",body:`高いカードがボードに1枚以上出る確率：約${pct.toFixed(0)}%。ペアを作って逆転する主なルート。`});
      }
    }
  }
  const suitedSide=hero[0].s===hero[1].s?"HERO":(villain[0].s===villain[1].s?"VILLAIN":null);
  if(suitedSide){
    const pct=suitedSide==="HERO"?result.heroFlush:result.villainFlush;
    items.push({side:suitedSide,title:"フラッシュ",body:`同じスートがボードに3枚以上出る確率：約${pct.toFixed(1)}%。フラッシュ完成のルート。`});
  }
  const connSide=Math.abs(highH[0]-highH[1])<=4 && highH[0]-highH[1]>=1?"HERO":(Math.abs(highV[0]-highV[1])<=4 && highV[0]-highV[1]>=1?"VILLAIN":null);
  if(connSide){
    const pct=connSide==="HERO"?result.heroStraight:result.villainStraight;
    items.push({side:connSide,title:"ストレート",body:`手札とボードで5連続のランクができる確率：約${pct.toFixed(1)}%。ストレートの追加ルート。`});
  }
  return items.slice(0,4);
}
function renderAnalysis(hero,villain,result){
  const items=handAnalysis(hero,villain,result);
  const labels={HERO:"HERO有利",VILLAIN:"相手有利",EVEN:"差なし"};
  const html=items.map(x=>{
    const match=x.body.match(/約([0-9]+(?:\\.[0-9]+)?)%/);
    const pct=match?Number(match[1]):null;
    // This is a visual cue for how often the described route/event occurs,
    // not a causal estimate of how many equity points it contributes.
    const filled=pct===null?5:Math.max(1,Math.min(5,Math.ceil(pct/20)));
    const meter=Array.from({length:5},(_,i)=>`<i class="${i<filled?'on':''}"></i>`).join("");
    const meterLabel=pct===null?"初期状態から保有":`発生頻度の目安 ${pct.toFixed(0)}%`;
    return `<article class="analysis-item"><div class="analysis-head"><b>${x.title}</b><span class="side-tag ${x.side.toLowerCase()}">${labels[x.side]}</span></div><div class="factor-meter" aria-label="${meterLabel}"><span class="meter-bars">${meter}</span><small>${meterLabel}</small></div><p>${x.body}</p></article>`;
  }).join("");
  $("hand-analysis").innerHTML=`<h3>勝率を左右する要素</h3>${html}<p class="analysis-note">※バーは勝ち筋・イベントの発生頻度の目安で、勝率への寄与ポイントではありません。要素同士は重複するため足し算できません。</p><p class="takeaway">${buildTakeaway(hero,villain,items)}</p>`;
}
function buildTakeaway(hero,villain,items){
  const pairH=hero[0].r===hero[1].r,pairV=villain[0].r===villain[1].r;
  if(pairH||pairV){const p=pairH?hero:villain, other=pairH?villain:hero;return `${p[0].r}${p[1].r}は既にペアを持つ一方、相手にはオーバーカードで逆転する道がある。ペアの現時点の強さと相手の改善ルートを比べよう。`;}
  return "ハイカードの高さだけでなく、ペアを作るルートとストレート・フラッシュの可能性も合わせて考えよう。";
}

function renderCards(target,hand){
  $(target).innerHTML=hand.map(c=>{
    const red=c.s==="h"||c.s==="d";
    return `<div class="card ${red?"red":""}"><span class="rank">${c.r==="T"?"10":c.r}</span><span class="suit">${SUIT_SYMBOL[c.s]}</span></div>`;
  }).join("");
}
function makeHints(hero,villain){
  const h=hero.map(c=>RANK_VALUE[c.r]).sort((a,b)=>b-a);
  const v=villain.map(c=>RANK_VALUE[c.r]).sort((a,b)=>b-a);
  const pairH=hero[0].r===hero[1].r, pairV=villain[0].r===villain[1].r;
  const suitedH=hero[0].s===hero[1].s, suitedV=villain[0].s===villain[1].s;
  const gapH=Math.abs(h[0]-h[1]),gapV=Math.abs(v[0]-v[1]);
  return [
    pairH||pairV ? "ポケットペアがある側は、ボードに頼らず現在の時点でワンペアを持っています。" : "まずは両者のハイカードと、2枚のランクの近さを比べてみましょう。",
    suitedH||suitedV ? "同じスートの2枚は、フラッシュを完成させるルートを持っています。" : "スートが異なる場合でも、ストレートやペアによる逆転ルートがあります。",
    "プリフロップでは、残り5枚のボードの組み合わせ全体を考えます。現時点のハンド順位だけで決めないようにしましょう。"
  ];
}
function loadStats(){
  try{return JSON.parse(localStorage.getItem(STORAGE_KEY))||{count:0,totalError:0,within3:0,hints:0,streak:0,bestStreak:0};}
  catch{return {count:0,totalError:0,within3:0,hints:0,streak:0,bestStreak:0};}
}
function saveStats(){localStorage.setItem(STORAGE_KEY,JSON.stringify(stats));}
function renderStats(){
  $("stat-count").textContent=stats.count;
  $("stat-error").textContent=stats.count?(stats.totalError/stats.count).toFixed(1)+"pt":"—";
  $("stat-accuracy").textContent=stats.count?(stats.within3/stats.count*100).toFixed(0)+"%":"—";
  $("stat-hints").textContent=stats.count?(stats.hints/stats.count*100).toFixed(0)+"%":"—";
  $("streak").textContent=stats.streak;
}
function newQuestion(){
  document.body.classList.remove("answered");
  answered=false;hintCount=0;questionCount++;
  current=chooseMatchup($("difficulty").value);
  current.hints=makeHints(current.hero,current.villain);
  renderCards("hero-cards",current.hero);renderCards("villain-cards",current.villain);
  $("estimate").value=50;$("estimate-value").textContent="50";
  $("question-number").textContent="QUESTION "+questionCount;
  $("result").classList.add("hidden");
  document.querySelectorAll(".hint-text").forEach(el=>{el.textContent="";el.classList.add("hidden");});
  document.querySelectorAll(".hint-button").forEach(b=>b.classList.remove("used"));
  $("submit").disabled=false;
}
function submitAnswer(){
  if(answered||!current)return;
  answered=true;$("submit").disabled=true;
  const estimate=Number($("estimate").value);
  const result=equityMonteCarlo(current.hero,current.villain);
  const error=Math.abs(estimate-result.equity);
  const heroEq=result.equity, villainEq=100-heroEq;
  $("result").classList.remove("hidden");
  $("error-value").textContent=error.toFixed(1);
  $("result-title").textContent=error<=3?"素晴らしい！":"結果を確認しよう";
  $("hero-equity").textContent=heroEq.toFixed(1)+"%";
  $("villain-equity").textContent=villainEq.toFixed(1)+"%";
  $("hero-bar").style.width=heroEq+"%";$("villain-bar").style.width=villainEq+"%";
  $("wins").textContent=(result.wins/result.trials*100).toFixed(1)+"%";
  $("ties").textContent=(result.ties/result.trials*100).toFixed(1)+"%";
  $("losses").textContent=(result.losses/result.trials*100).toFixed(1)+"%";
  $("result-explanation").textContent=`あなたの予想 ${estimate.toFixed(0)}% ／ 推定値との差 ${error.toFixed(1)}pt`;
  renderAnalysis(current.hero,current.villain,result);
  document.body.classList.add("answered");
  stats.count++;stats.totalError+=error;if(error<=3)stats.within3++;stats.hints+=hintCount;
  stats.streak=error<=3?stats.streak+1:0;stats.bestStreak=Math.max(stats.bestStreak,stats.streak);
  saveStats();renderStats();
}
$("estimate").addEventListener("input",e=>$("estimate-value").textContent=e.target.value);
$("submit").addEventListener("click",submitAnswer);
$("new-question").addEventListener("click",newQuestion);
$("continue").addEventListener("click",newQuestion);
$("difficulty").addEventListener("change",newQuestion);
document.querySelectorAll(".hint-button").forEach(button=>button.addEventListener("click",()=>{
  if(!current)return;
  const i=Number(button.dataset.hint),el=$("hint-"+i);
  if(el.classList.contains("hidden")){el.textContent=current.hints[i];el.classList.remove("hidden");button.classList.add("used");hintCount++;}
}));
$("reset-stats").addEventListener("click",()=>{
  if(confirm("この端末に保存した学習記録をすべてリセットしますか？")){
    stats={count:0,totalError:0,within3:0,hints:0,streak:0,bestStreak:0};saveStats();renderStats();
  }
});
renderStats();newQuestion();
