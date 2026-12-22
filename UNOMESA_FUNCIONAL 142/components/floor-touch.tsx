"use client";
import {ReservationViewSwitch} from './reservation-view-switch';
import {DateNavigator} from "./date-navigator";
import {usePanelViewport} from "./use-panel-viewport";
import {createContext,useContext,useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {Settings,X,SlidersHorizontal,MoreHorizontal,Plus,CalendarDays,Maximize2,Minimize2,List,ChevronLeft,ChevronRight} from 'lucide-react';
import {DashboardMenuButton} from './dashboard-frame';
import {isAppMode} from '@/lib/app-mode';
export type TouchPanelName='filters'|'agenda'|'tools'|'day'|null;
type Context={enabled:boolean;panel:TouchPanelName;open:(panel:TouchPanelName)=>void;en:boolean;agendaFooter?:ReactNode;expanded?:boolean;toggleExpanded?:()=>void};
export const FloorTouchContext=createContext<Context>({enabled:false,panel:null,open:()=>{},en:false});
export function useTouchFloor(enabled=true){const [touch,setTouch]=useState(false);useEffect(()=>{const media=matchMedia('(max-width:700px), (any-pointer:coarse)');const read=()=>setTouch(enabled&&(isAppMode()||media.matches));read();media.addEventListener('change',read);return()=>media.removeEventListener('change',read)},[enabled]);return touch;}
export function FloorTouchPanel({name,title,side='right',children}:{name:Exclude<TouchPanelName,null>;title:string;side?:'left'|'right';children:ReactNode}){
 const ctx=useContext(FloorTouchContext),ref=useRef<HTMLElement>(null),id=useId(),start=useRef<{x:number;y:number}|null>(null),open=ctx.enabled&&ctx.panel===name;
 const viewportStyle=usePanelViewport(open);
 const [expanded,setExpanded]=useState(false),agenda=name==='agenda';
 useEffect(()=>{if(!open)setExpanded(false)},[open]);
 const close=useRef(()=>ctx.open(null));close.current=()=>ctx.open(null);
 useEffect(()=>{if(!open)return;const previous=document.activeElement as HTMLElement|null;ref.current?.querySelector<HTMLButtonElement>('.touchPanelClose')?.focus({preventScroll:true});
 const keys=(e:KeyboardEvent)=>{if((e.target as Element)?.closest('.overlay,dialog[open]'))return;if(e.key==='Escape'){e.preventDefault();close.current()}if(e.key==='Tab'&&!agenda){const nodes=Array.from(ref.current?.querySelectorAll<HTMLElement>('button,input,select,textarea,a[href],[tabindex="0"]')||[]).filter(el=>el.getClientRects().length&&!(el as HTMLButtonElement).disabled);const first=nodes[0],last=nodes.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}}};document.addEventListener('keydown',keys);return()=>{document.removeEventListener('keydown',keys);if(previous?.isConnected)previous.focus({preventScroll:true})};},[open,agenda]);
 if(!ctx.enabled)return <>{children}</>;
 return createPortal(<div className={`floorPlan touchPanelLayer touchPanelLayer-${name} ${open?'isOpen':''} ${expanded?'isExpanded':''}`} aria-hidden={!open} inert={!open} style={viewportStyle}>
  {!agenda&&<button tabIndex={-1} className="touchPanelShade" aria-label={ctx.en?'Close panel':'Cerrar panel'} onClick={()=>ctx.open(null)}/>}
  <section ref={ref} role="dialog" aria-modal={open&&!agenda?true:undefined} aria-labelledby={id} className={`touchPanel touchPanel-${side}`}>
   <header className="touchPanelHandle" style={{touchAction:'none'}} onPointerDown={e=>{if(e.pointerType==='mouse'||(e.target as Element).closest('button'))return;start.current={x:e.clientX,y:e.clientY};e.currentTarget.setPointerCapture(e.pointerId)}} onPointerUp={e=>{const a=start.current;start.current=null;if(!a)return;const dx=e.clientX-a.x,dy=e.clientY-a.y;if(agenda&&Math.abs(dy)>55&&Math.abs(dx)<60){if(dy<0)setExpanded(true);else if(expanded)setExpanded(false);else ctx.open(null);return;}if(Math.abs(dy)<70&&(side==='right'?dx>65:dx< -65))ctx.open(null)}} onPointerCancel={()=>{start.current=null}}>
    <div><span className="touchPanelGrip"/><h2 id={id}>{title}</h2></div>{agenda&&<button type="button" className="touchPanelExpand" onClick={()=>setExpanded(v=>!v)} aria-label={expanded?(ctx.en?'Collapse details':'Reducir detalles'):(ctx.en?'Expand details':'Ampliar detalles')}>{expanded?<Minimize2 size={18}/>:<Maximize2 size={18}/>}</button>}<button type="button" className="touchPanelClose" onClick={()=>ctx.open(null)} aria-label={ctx.en?'Back to map':'Volver al plano'}><X size={22}/></button>
   </header>
   <div className="touchPanelBody">{children}</div>
   {name==='agenda'&&ctx.agendaFooter?<div className="touchStickyActions">{ctx.agendaFooter}</div>:<button className="touchReturn" type="button" onClick={()=>ctx.open(null)}>{ctx.en?'Back to map':'Volver al plano'}</button>}
  </section>
 </div>,document.body);
}
export function FloorTouchHeader({onSetup,restaurant,date,time,onPrevious,onNext,onChange,onList,onAgenda,onCreate,disabled,createDisabled,editing,count,allDay,onToggleAll}:{onSetup?:()=>void;restaurant:string;date:string;time:string;onPrevious:()=>void;onNext:()=>void;onChange:(date:string)=>void;onList?:()=>void;onAgenda?:()=>void;onCreate?:()=>void;disabled:boolean;createDisabled?:boolean;editing:boolean;count:number;allDay:boolean;onToggleAll:()=>void}){
 const ctx=useContext(FloorTouchContext),say=(a:string,b:string)=>ctx.en?b:a;
 if(!ctx.enabled)return null;
 const setup=onSetup&&<button type="button" className="touchSetupButton" onClick={onSetup} aria-label={say('Configurar mapa','Set up floor plan')} title={say('Configurar mapa','Set up floor plan')}><Settings size={20}/></button>;
 if(ctx.expanded)return <header className="touchFloorHeader floorExpandedHeader">
  <button type="button" className="floorExpandToggle" onClick={ctx.toggleExpanded} aria-label={say('Volver a la vista normal','Back to normal view')}><Minimize2 size={19}/><span>{say('Volver','Back')}</span></button>
  <button type="button" className="floorExpandedDate" disabled={disabled} onClick={()=>ctx.open('filters')} aria-label={say('Cambiar fecha, hora y filtros','Change date, time and filters')}><CalendarDays size={18}/><span><strong>{new Intl.DateTimeFormat(ctx.en?'en-US':'es-GT',{day:'numeric',month:'short',year:'numeric'}).format(new Date(`${date}T12:00:00`))}</strong><small>{time}</small></span></button>
  {setup}<button className="touchAgendaButton" type="button" onClick={()=>onAgenda?onAgenda():ctx.open('agenda')} aria-label={say('Reservaciones','Reservations')}><CalendarDays size={20}/><b>{count}</b></button>
  <button type="button" onClick={()=>ctx.open('tools')} aria-label={say('Opciones del plano','Floor options')}><MoreHorizontal size={22}/></button>
 </header>;
 return <>
  <header className="touchFloorHeader"><DashboardMenuButton/><div><small>{restaurant}</small><h2>{editing?say('Editar plano','Edit floor plan'):say('Plano de mesas','Floor plan')}</h2></div>
   {ctx.toggleExpanded&&<button type="button" className="floorExpandToggle" data-expand-floor="true" onClick={ctx.toggleExpanded} aria-label={say('Ampliar plano','Expand floor plan')} title={say('Ampliar plano','Expand floor plan')}><Maximize2 size={19}/></button>}
   {setup}<button className="touchAgendaButton" type="button" onClick={()=>onAgenda?onAgenda():ctx.open('agenda')} aria-label={say('Reservaciones','Reservations')}><CalendarDays size={20}/><b>{count}</b></button>
   <button type="button" onClick={()=>ctx.open('tools')} aria-label={say('Opciones del plano','Floor options')}><MoreHorizontal size={22}/></button>
  </header>
  <div className="touchViewBar">
   {onList&&<ReservationViewSwitch view="floor" en={ctx.en} onChange={()=>onList()}/>}
   {!editing&&<button type="button" className="touchAllReservations" aria-label={say('Mostrar todas las reservas del día','Show all reservations for the day')} aria-pressed={allDay} disabled={disabled} onClick={onToggleAll}><CalendarDays size={16}/><span>{say('Todo el día','All day')}</span><span className="touchToggleTrack" aria-hidden="true"/></button>}
  </div>
  <div className="touchDateControls">
   <DateNavigator compact date={date} en={ctx.en} disabled={disabled} min="2000-01-01" max="2100-12-31" onPrevious={onPrevious} onNext={onNext} onChange={onChange}/>
   <button type="button" className="touchTimeFilters" disabled={disabled} onClick={()=>ctx.open('filters')} aria-label={`${say('Hora y filtros','Time and filters')}: ${time}`}><SlidersHorizontal size={17}/><span><strong>{time}</strong><small>{say('Filtros','Filters')}</small></span></button>
  </div>
 </>;
}
/** The date card has a separate time/filter action. The left swipe zone belongs to the main menu. */
export function FloorTouchEdges({onAgenda}:{onAgenda?:()=>void}) {
 const ctx=useContext(FloorTouchContext),start=useRef<{x:number;y:number}|null>(null),suppressClick=useRef(false);
 if(!ctx.enabled)return null;
 const open=()=>onAgenda?onAgenda():ctx.open('agenda');
 return <button type="button" className="touchFloorEdge right" data-menu-swipe="off"
  aria-label={ctx.en?'Reservations panel':'Panel de reservaciones'} style={{touchAction:'none'}}
  onClick={()=>{if(suppressClick.current){suppressClick.current=false;return;}open()}}
  onPointerDown={e=>{e.stopPropagation();start.current={x:e.clientX,y:e.clientY};suppressClick.current=false;e.currentTarget.setPointerCapture(e.pointerId)}}
  onPointerUp={e=>{e.stopPropagation();const a=start.current;start.current=null;if(!a)return;const dx=e.clientX-a.x,dy=e.clientY-a.y;suppressClick.current=Math.hypot(dx,dy)>12;if(dx< -28&&Math.abs(dx)>Math.abs(dy)*1.6)open()}}
  onPointerCancel={()=>{start.current=null;suppressClick.current=true}}><span/></button>;
}

export function FloorTouchOverlays({children}:{children:ReactNode}){const ctx=useContext(FloorTouchContext);return ctx.enabled?createPortal(<div className="floorPlan touchModalLayer">{children}</div>,document.body):<>{children}</>;}
