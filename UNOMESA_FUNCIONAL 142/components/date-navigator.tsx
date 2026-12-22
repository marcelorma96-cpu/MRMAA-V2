"use client";
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {CalendarDays,ChevronLeft,ChevronRight,SlidersHorizontal} from 'lucide-react';
import {DateCalendar} from './date-calendar';
import {calendarDate,calendarISO,shiftCalendarDay} from '@/lib/calendar-date';
import styles from './date-navigator.module.css';

export {shiftCalendarDay} from '@/lib/calendar-date';
type Props={date:string;en?:boolean;caption?:string;detail?:string;compact?:boolean;disabled?:boolean;min?:string;max?:string;
 onPrevious:()=>void;onNext:()=>void;onChange?:(date:string)=>void;onFilters?:()=>void;onToday?:()=>void};
/** The adjacent days travel with the finger; only a completed gesture commits a date. */
export function DateNavigator(props:Props){
 const {date,en=false,caption,detail,compact=false,disabled=false,min,max,onChange,onFilters,onToday}=props;
 const viewport=useRef<HTMLDivElement>(null), latest=useRef(props);
 latest.current=props;
 const [offset,setOffset]=useState(0),[settling,setSettling]=useState(false),[calendarOpen,setCalendarOpen]=useState(false);
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null),busy=useRef(false),suppress=useRef(0);
 const drag=useRef<{id:number;x:number;y:number;dx:number;locked:boolean}|null>(null);
 const unavailable=()=>latest.current.disabled||!!viewport.current?.closest('[inert]');
 const permitted=(delta:number)=>{const p=latest.current,n=shiftCalendarDay(p.date,delta);return !unavailable()&&!(p.min&&n<p.min)&&!(p.max&&n>p.max)};
 const reset=()=>{drag.current=null;busy.current=false;setSettling(false);setOffset(0);if(timer.current!==null)clearTimeout(timer.current);timer.current=null};
 useLayoutEffect(reset,[date,disabled]);
 useEffect(()=>{setCalendarOpen(false)},[date,disabled]);
 useEffect(()=>()=>{if(timer.current)clearTimeout(timer.current)},[]);
 const step=(delta:-1|1)=>{
  reset();
  if(!permitted(delta))return;
  if(delta>0)latest.current.onNext();else latest.current.onPrevious();
 };
 const settle=(delta:-1|0|1)=>{
  if(busy.current)return;
  busy.current=true;drag.current=null;setSettling(true);
  const commit=delta!==0&&permitted(delta);
  setOffset(commit?-delta*(viewport.current?.clientWidth||240):0);
  const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
  timer.current=setTimeout(()=>{
   // Also reset when an unsaved-layout confirmation rejects the date change.
   if(commit)step(delta);else reset();
  },reduce?0:220);
 };
 const locale=en?'en-US':'es-GT';
 const renderDay=(value:string)=>{
  const day=calendarDate(value);
  return <><small>{new Intl.DateTimeFormat(locale,{weekday:'long'}).format(day)}</small><strong>{new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',year:'numeric'}).format(day)}</strong>{detail&&<span>{detail}</span>}</>;
 };
 const openCalendar=()=>{if(unavailable()||busy.current)return;reset();setCalendarOpen(true)};
 const chooseDate=(value:string)=>{if(unavailable())return;reset();onChange?.(value)};
 const chooseToday=()=>{if(unavailable())return;reset();if(onToday)onToday();else onChange?.(calendarISO(new Date()))};
 const today=calendarISO(new Date()),todayAllowed=!(min&&today<min)&&!(max&&today>max);
 return <div className={styles.navigator} data-date-navigator="true" data-compact={compact||undefined} data-menu-swipe="off" translate="no" role="group" aria-label={en?'Browse dates':'Navegar fechas'}>
  <div className={styles.heading}><span><CalendarDays size={14}/>{caption||(en?'Date':'Fecha')}</span>{(onToday||onChange)&&<button type="button" disabled={disabled||!todayAllowed} onClick={chooseToday}>{en?'Today':'Hoy'}</button>}</div>
  <div className={styles.row}>
   <button type="button" className={styles.arrow} disabled={disabled||!!(min&&shiftCalendarDay(date,-1)<min)} onClick={()=>step(-1)} aria-label={en?'Previous day':'Día anterior'}><ChevronLeft size={22}/></button>
   <div ref={viewport} className={styles.viewport}
    onPointerDown={e=>{
     if(!e.isPrimary){if(drag.current){suppress.current=Date.now()+500;settle(0)}return}
     if(busy.current||unavailable()||e.button!==0||e.clientX<24||e.clientX>innerWidth-24)return;
     suppress.current=0;
     drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,dx:0,locked:false};
    }}
    onPointerMove={e=>{
     const g=drag.current;if(!g||e.pointerId!==g.id)return;
     if(unavailable()){reset();return}
     const dx=e.clientX-g.x,dy=e.clientY-g.y;
     if(!g.locked){if(Math.abs(dx)<10&&Math.abs(dy)<10)return;if(Math.abs(dx)<Math.abs(dy)*1.6){drag.current=null;return}g.locked=true;e.currentTarget.setPointerCapture(e.pointerId)}
     e.preventDefault();g.dx=dx;suppress.current=Date.now()+500;
     const width=e.currentTarget.clientWidth;
     setOffset(permitted(dx<0?1:-1)?Math.max(-width,Math.min(width,dx)):dx*.15);
    }}
    onPointerUp={e=>{
     const g=drag.current;if(!g||g.id!==e.pointerId)return;
     drag.current=null;if(!g.locked)return;
     suppress.current=Date.now()+500;
     settle(Math.abs(g.dx)>=Math.min(56,e.currentTarget.clientWidth*.25)?(g.dx<0?1:-1):0);
    }}
    onPointerCancel={()=>{if(drag.current){suppress.current=Date.now()+500;settle(0)}}}
    onLostPointerCapture={e=>{if(e.target===e.currentTarget&&drag.current?.locked)settle(0)}}
    onClickCapture={e=>{if(e.detail!==0&&Date.now()<suppress.current){e.preventDefault();e.stopPropagation()}}}>
    {/* Keep the selected day in normal flow. Only a swipe needs a neighboring
        date and a transform. A committed date gets a fresh, stationary track. */}
    <div key={date} className={styles.track} aria-hidden="true" style={{
     transform:offset ? `translateX(${offset}px)` : undefined,
     transition:settling?'transform 220ms cubic-bezier(.2,.8,.2,1)':undefined
    }}>
     <time className={styles.day} dateTime={date}>{renderDay(date)}</time>
     {(offset!==0||settling)&&[-1,1].map(delta=>
      <div key={delta} className={`${styles.day} ${styles.neighbor}`} style={{left:`${delta*100}%`}}>{renderDay(shiftCalendarDay(date,delta))}</div>
     )}
    </div>
    {onChange&&<button className={styles.calendarTarget} type="button" disabled={disabled} tabIndex={compact?0:-1} aria-haspopup="dialog" aria-expanded={calendarOpen} aria-label={`${en?'Choose date':'Elegir fecha'}: ${date}`} onClick={openCalendar}>{compact&&<CalendarDays className={styles.compactCalendarIcon} size={14}/>}</button>}
   </div>
   <button type="button" className={styles.arrow} disabled={disabled||!!(max&&shiftCalendarDay(date,1)>max)} onClick={()=>step(1)} aria-label={en?'Next day':'Día siguiente'}><ChevronRight size={22}/></button>
  </div>
  <div className={styles.actions}>
   {onChange&&<button type="button" disabled={disabled} aria-haspopup="dialog" aria-expanded={calendarOpen} onClick={openCalendar}><CalendarDays size={16}/>{en?'Choose date':'Elegir fecha'}</button>}
   {onFilters&&<button type="button" disabled={disabled} onClick={onFilters}><SlidersHorizontal size={16}/>{en?'Time & filters':'Hora y filtros'}</button>}
  </div>
  <span className={styles.live} aria-live="polite" aria-atomic="true">{date}</span>
  {calendarOpen&&!disabled&&onChange&&<DateCalendar date={date} en={en} min={min} max={max} onChange={chooseDate} onToday={chooseToday} onClose={()=>setCalendarOpen(false)}/>}
 </div>;
}
