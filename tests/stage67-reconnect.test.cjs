// Run: node --test tests/stage57-reconnect.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { runInNewContext } = require("node:vm");
const html = fs.readFileSync(path.resolve(__dirname, "../stage67.html"), "utf8");
const script = html.split("<script>")[1].split("</script>")[0];

function fixture({ unsupported = false, dropFirstPushSnapshot = false, schema=6 } = {}) {
  const els = new Map(), handlers = {}, options = {}, sends = [], jobs = new Map();
  const make = () => ({
    value: "", checked: false, options: [], children: [], style: {}, dataset: {},
    replaceChildren(...a) { this.options = [...a]; this.children = [...a]; this.value = a[0]?.value || ""; },
    add(o) { this.options.push(o); },
    append(o) { this.children.push(o); },
    setAttribute(k,v) { this.dataset[k] = v; },
  });
  const el = k => { if (!els.has(k)) els.set(k, make()); return els.get(k); };
  el("push").checked = true; el("interval").value = "500";
  let time = 0, serial = 0, nextSnapshotIsPushRefresh = false;
  const req = (cmd, seq, body, error=0) => {
    const b = [1,cmd,seq,error,...body], sum = (-b.reduce((x,y)=>x+y,0))&127;
    return [240,125,78,66,...b,sum,247];
  };
  const input = {id:"a", name:"NEXFOOT",state:"connected",open:async()=>{}};
  const output = {id:"b", name:"NEXFOOT",state:"connected",open:async()=>{},send(b) {
    const cmd = b[5], seq = b[6], p = Array.from(b.slice(7,-2));
    sends.push({at:time,cmd,p});
    if(p.join(",")==="25,1" && dropFirstPushSnapshot){
      nextSnapshotIsPushRefresh=true;dropFirstPushSnapshot=false;
    }
    if(p[0]===12 && nextSnapshotIsPushRefresh){
      nextSnapshotIsPushRefresh=false;
      input.onmidimessage?.({data:req(cmd,seq,[12])});return;
    }
    const body = cmd===1?[80,79,78,71]:cmd===2?[4,0,1,0,0,11]:
      p[0]===0?[0,schema,schema===6?84:60,0,0,0,0,0]:p[0]===25?[25,p[1],p[1]]:snapshot();
    input.onmidimessage?.({data:req(cmd,seq,body,unsupported && p[0]===25?4:0)});
  }};
  const access = {inputs:new Map([["a", input]]), outputs:new Map([["b",output]])};
  function snapshot(){return [12,1,0,1,1,1,1,0,0,0,0,0,127,0,0,0,0,0,0,0,0,127];}
  const document={getElementById:el, createElement:make, hidden:false, addEventListener(k,f){handlers[k]=f}};
  runInNewContext(script,{
    document,
    navigator:{requestMIDIAccess:async()=>access},
    performance:{now:()=>time}, localStorage:{getItem:()=>null},
    Option: function(label,value){Object.assign(this,{label,value})},
    setTimeout(f,ms){jobs.set(++serial,{f,at:time+ms});return serial;},
    clearTimeout(id){jobs.delete(id);}
  });
  async function flush(){for(let i=0;i<40;i++)await Promise.resolve();}
  return {
    el,sends,input,output,access,
    hide(){document.hidden=true;handlers.visibilitychange();},
    show(){document.hidden=false;handlers.visibilitychange();},
    oldHandler(){return input.onmidimessage;},
    event(){return {data:req(0x60,0,[26,...snapshot().slice(1)])};},
    async start(){await el("connect").onclick();await el("start").onclick();await flush();},
    async advance(target){
      for(;;){const next=[...jobs].sort((a,b)=>a[1].at-b[1].at)[0];
        if(!next||next[1].at>target)break;const [id,j]=next;
        time=j.at;jobs.delete(id);j.f();await flush();
      }
      time=target;
    },
    push(){input.onmidimessage?.({data:req(0x60,0,[26,...snapshot().slice(1)])});},
    change(port,state){port.state=state;access.onstatechange({port});},
    sub(){return sends.filter(x=>x.p.join(",")==="25,1");}
  };
}

test("short push gap polls then resubscribes and reads a fresh snapshot",async()=>{
  const f=fixture();await f.start();f.push();
  assert.equal(f.sub().length,1);
  await f.advance(3100);
  assert.match(f.el("status").textContent,/조회/);
  assert.equal(f.sub().length,1);
  await f.advance(4100);
  assert.equal(f.sub().length,2);
  const i=f.sends.indexOf(f.sub()[1]);
  assert.deepEqual(f.sends[i+1].p,[12]);
  assert.match(f.el("status").textContent,/푸시/);
  f.push();await f.advance(4800);
  assert.equal(f.sub().length,2);
});
test("same MIDI pair reconnects automatically; similar port does not replace it",async()=>{
  const f=fixture();await f.start();f.change(f.output,"disconnected");
  assert.equal(f.el("stage").dataset["data-live"],"false");
  const other={...f.output,id:"other",state:"connected"};
  f.access.outputs.set("other",other);f.change(other,"connected");
  await f.advance(2500);assert.equal(f.sub().length,1);
  f.change(f.output,"connected");await f.advance(3500);
  assert.equal(f.sub().length,2);
  assert.equal(f.el("stage").dataset["data-live"],"true");
});
test("manual stop cancels a scheduled reconnect",async()=>{
  const f=fixture();await f.start();f.change(f.input,"disconnected");f.change(f.input,"connected");
  await f.el("stop").onclick();await f.advance(8000);
  assert.equal(f.sub().length,1);
  assert.equal(f.el("stage").dataset["data-live"],"false");
});
test("older firmware keeps polling without repeated unsupported subscriptions",async()=>{
  const f=fixture({unsupported:true});await f.start();await f.advance(14000);
  assert.equal(f.sub().length,1);
  assert.match(f.el("status").textContent,/조회/);
  assert.equal(f.el("stage").dataset["data-live"],"true");
});
test("missing push heartbeats cannot cause endless resubscriptions",async()=>{
  const f=fixture();await f.start();await f.advance(20000);
  assert.equal(f.sub().length,3);
  assert.match(f.el("status").textContent,/조회/);
});

test("hiding the page suspends reconnect until visible",async()=>{
  const f=fixture();await f.start();f.change(f.input,"disconnected");f.change(f.input,"connected");
  f.hide();await f.advance(8000);
  assert.equal(f.sub().length,1);
  assert.equal(f.el("stage").dataset["data-live"],"false");
  f.show();await f.advance(9000);assert.equal(f.sub().length,2);assert.equal(f.el("stage").dataset["data-live"],"true");
});

test("a malformed push refresh does not tear down a healthy polling session",async()=>{
  const f=fixture({dropFirstPushSnapshot:true});await f.start();
  assert.match(f.el("status").textContent,/조회/);
  assert.equal(f.el("stage").dataset["data-live"],"true");
  assert.equal(f.el("stop").disabled,false);
  await f.advance(2500);
  assert.equal(f.sends.filter(x=>x.cmd===1).length,1);
  assert.equal(f.sub().length,2);
  assert.match(f.el("status").textContent,/푸시/);
});

test("schema 5 remains compatible",async()=>{const f=fixture({schema:5});await f.start();f.push();assert.equal(f.el("stage").dataset["data-live"],"true");});

test("old epoch handler cannot refresh new session or hidden screen",async()=>{const f=fixture();await f.start();const old=f.oldHandler();f.hide();old(f.event());assert.equal(f.el("stage").dataset["data-live"],"false");f.show();await f.advance(1000);assert.equal(f.sub().length,2);f.change(f.output,"disconnected");old(f.event());assert.equal(f.el("stage").dataset["data-live"],"false");assert.match(f.el("legend").textContent,/재연결 후/);});
test("manual stop while hidden prevents foreground restart",async()=>{const f=fixture();await f.start();f.hide();await f.el("stop").onclick();f.show();await f.advance(9000);assert.equal(f.sub().length,1);});
