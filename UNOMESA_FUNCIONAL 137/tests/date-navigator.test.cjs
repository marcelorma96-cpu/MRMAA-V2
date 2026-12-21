const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript');
const React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');
const calendar = require('./helpers/load-ts.cjs')('lib/calendar-date.ts');
const code = ts.transpileModule(fs.readFileSync('components/date-navigator.tsx','utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}
}).outputText;

// Run the real date controls and simulate the browser's delayed swipe completion.
function fixture(options={}) {
  let date='2026-12-16', cursor=0, tree, callback, commits=0;
  const slots=[],effects=[];
  const hooks={
    useRef(current){const i=cursor++;return slots[i]??={current};},
    useState(value){const i=cursor++;if(!(i in slots))slots[i]=value;return [slots[i],next=>{slots[i]=next;}];},
    useEffect(fn,deps){const i=cursor++; if(!slots[i]||deps.some((v,j)=>slots[i][j]!==v)){slots[i]=deps;effects.push(fn);}},
    useLayoutEffect(fn,deps){hooks.useEffect(fn,deps);}
  };
  const out={}, deps={react:hooks,'./date-calendar':{DateCalendar:()=>null},'@/lib/calendar-date':calendar,
    './date-navigator.module.css':{default:new Proxy({},{get:(_,key)=>key})}};
  vm.runInNewContext(code,{exports:out,require:key=>deps[key]||require(key),Date,Intl,innerWidth:900,
    matchMedia:()=>({matches:false}),setTimeout:fn=>{callback=fn;return 1;},clearTimeout:()=>{callback=null;}});
  const select=value=>{date=value;commits++;};
  function render(){
    for(let n=0;n<3;n++){
      cursor=0;
      tree=out.DateNavigator({date,onChange:select,onNext:()=>select(calendar.shiftCalendarDay(date,1)),
        onPrevious:()=>select(calendar.shiftCalendarDay(date,-1)),...options});
      if(!effects.length)break;
      effects.splice(0).forEach(fn=>fn());
    }
    return renderToStaticMarkup(tree);
  }
  function find(name){
    const all=[];
    function walk(el){if(!React.isValidElement(el))return;all.push(el);React.Children.forEach(el.props.children,walk);}
    walk(tree);
    return all.find(el=>el.props.className===name||el.props['aria-label']===name||el.type?.name===name);
  }
  function swipe(dx){
    const view=find('viewport').props;
    const p={isPrimary:true,button:0,clientX:300,clientY:50,pointerId:3,currentTarget:{clientWidth:320,setPointerCapture(){}},preventDefault(){}};
    view.onPointerDown(p);
    view.onPointerMove({...p,clientX:300+dx});
    view.onPointerUp(p);
    return render();
  }
  render();
  return {render,find,swipe,step:label=>{find(label).props.onClick();return render();},flush:()=>{callback?.();return render();},
    get count(){return commits;},get date(){return date;}};
}
function check(f,iso,weekday){
  const html=f.render();
  assert.equal(f.date,iso);
  assert.equal(f.find('track').key,iso);
  assert.equal(f.find('track').props.style.transform,undefined);
  assert.equal(f.find('day').props.dateTime,iso);
  assert.equal(f.find('live').props.children,iso);
  assert.equal((html.match(/<time /g)||[]).length,1);
  assert.match(html,new RegExp('<small>'+weekday+'</small>','i'));
}
test('map arrows immediately advance the visible date and the accessible label together',()=>{
  const f=fixture();
  check(f,'2026-12-16','miércoles');
  f.step('Día siguiente');f.step('Día siguiente');
  check(f,'2026-12-18','viernes');
  assert.match(f.render(),/18 dic 2026/);assert.doesNotMatch(f.render(),/16 dic 2026|miércoles/);
  f.step('Día anterior');check(f,'2026-12-17','jueves');
  f.step('Elegir fecha: 2026-12-17');f.find('DateCalendar').props.onChange('2026-12-31');
  f.render();f.step('Día siguiente');check(f,'2027-01-01','viernes');
});
test('compact swipe commits once and a cancelled swipe returns to the selected day',()=>{
  const f=fixture({en:true,compact:true});
  f.swipe(-120);assert.equal(f.count,0);f.flush();check(f,'2026-12-17','Thursday');
  f.swipe(20);f.flush();check(f,'2026-12-17','Thursday');assert.equal(f.count,1);
  f.swipe(140);f.flush();check(f,'2026-12-16','Wednesday');assert.equal(f.count,2);
});
test('an arrow supersedes an unfinished swipe and the limits still apply',()=>{
  const f=fixture({min:'2026-12-15',max:'2026-12-17'});
  f.swipe(-120);f.step('Día anterior');f.flush();
  check(f,'2026-12-15','martes');assert.equal(f.count,1);
  assert.equal(f.find('Día anterior').props.disabled,true);
  f.swipe(150);f.flush();check(f,'2026-12-15','martes');assert.equal(f.count,1);
});
