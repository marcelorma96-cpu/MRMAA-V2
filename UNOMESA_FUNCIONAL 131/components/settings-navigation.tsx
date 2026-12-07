"use client";
import {useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {Building2,Globe,CalendarDays,FileText,Clock3,Users,KeyRound,UserRound,CreditCard,ShieldCheck,LifeBuoy,ChevronRight,Check,Settings2,ArrowLeft} from 'lucide-react';
import {isAppMode} from '@/lib/app-mode';

const sections = {
 general: {label:['General','General'], description:['Identidad y preferencias','Identity and preferences'], icon:Building2},
 publica: {label:['Página pública','Public page'], description:['Su restaurante en línea','Your restaurant online'], icon:Globe},
 reservaciones: {label:['Reservaciones','Reservations'], description:['Áreas, mesas y preferencias','Rooms, tables and preferences'], icon:CalendarDays},
 cotizaciones: {label:['Cotizaciones','Quotes'], description:['Productos y documentos','Products and documents'], icon:FileText},
 horarios: {label:['Horarios','Schedules'], description:['Turnos y equipo','Shifts and team'], icon:Clock3},
 usuarios: {label:['Usuarios y accesos','Users and access'], description:['Equipo, permisos y PIN','Team, permissions and PINs'], icon:Users},
 'verificación en dos pasos': {label:['Verificación en dos pasos','Two-step verification'], description:['Proteja su inicio de sesión','Protect your sign-in'], icon:KeyRound},
 seguridad: {label:['Seguridad','Security'], description:['Sesiones, papelera e historial','Sessions, trash and history'], icon:ShieldCheck},
 cuenta: {label:['Cuenta','Account'], description:['Su perfil y preferencias','Your profile and preferences'], icon:UserRound},
 suscripción: {label:['Suscripción','Subscription'], description:['Plan y facturación','Plan and billing'], icon:CreditCard},
 soporte: {label:['Soporte','Support'], description:['Ayuda con su cuenta','Help with your account'], icon:LifeBuoy},
};
const groups = [
 {label:['Restaurante','Restaurant'],keys:['general','publica','reservaciones','cotizaciones','horarios']},
 {label:['Equipo y acceso','Team & access'],keys:['usuarios','verificación en dos pasos','seguridad']},
 {label:['Cuenta y ayuda','Account & help'],keys:['cuenta','suscripción','soporte']},
];
type Props={language:string;active:string;tabs:string[];onSelect:(key:string)=>boolean};
/** Permission-filtered navigation. A cancelled draft confirmation keeps the panel open. */
export function SettingsChoices({language,active,tabs,onSelect}:Props){
 const i=language==='en'?1:0;
 return <aside className="settingsNavigation" aria-label={i?'Settings sections':'Secciones de configuración'} translate="no">
  <div className="settingsNavIntro"><span className="settingsNavEmblem" aria-hidden="true"><Settings2 size={24}/></span><div><span>{i?'YOUR WORKSPACE':'SU ESPACIO'}</span><h3>{i?'Make it yours':'A su manera'}</h3><p>{i?'Everything you need to manage your restaurant.':'Todo para organizar su restaurante.'}</p></div></div>
  {groups.map(group=>{const visible=group.keys.filter(key=>tabs.includes(key));return visible.length>0&&<section className="settingsNavGroup" key={group.keys[0]}><h3>{group.label[i]}</h3><div>{visible.map(key=>{
   const item=sections[key as keyof typeof sections],Icon=item.icon,selected=active===key;
   return <button type="button" className={selected?'active':''} data-section={key} aria-current={selected?'page':undefined} onClick={()=>onSelect(key)} key={key}>
    <span className="settingsChoiceIcon" aria-hidden="true"><Icon size={21}/></span><span className="settingsChoiceText"><strong>{item.label[i]}</strong><small>{item.description[i]}</small></span><span className="settingsChoiceArrow" aria-hidden="true">{selected?<Check size={17}/>:<ChevronRight size={17}/>}</span>
   </button>;
  })}</div></section>})}
 </aside>;
}
export function SettingsNavigation({children, direct, onBack, ...props}:Props & {children:ReactNode;direct?:boolean;onBack:()=>boolean}){
 const [compact,setCompact]=useState(()=>typeof window!=="undefined"&&(isAppMode()||matchMedia("(max-width:850px)").matches));
 const [detail,setDetail]=useState(!!direct);
 const position=useRef(0), returnTo=useRef(""), back=useRef<HTMLButtonElement>(null), index=useRef<HTMLDivElement>(null);
 const navigating=useRef(false);
 useLayoutEffect(()=>{
   const narrow=matchMedia("(max-width:850px)");
   const resize=()=>{const small=isAppMode()||narrow.matches;setCompact(small);if(!small)setDetail(true);};
   resize();narrow.addEventListener("change",resize);return ()=>narrow.removeEventListener("change",resize);
 },[]);
 useLayoutEffect(()=>{
   if(!compact||!navigating.current)return;
   navigating.current=false;
   const target=detail?back.current:index.current?.querySelector<HTMLButtonElement>('[data-section="'+returnTo.current+'"]');
   target?.focus({preventScroll:true});
   window.scrollTo({top:detail?0:position.current,behavior:"instant"});
 },[compact,detail]);
 if(!compact)return <><SettingsChoices {...props}/>{children}</>;
 if(!detail||!props.tabs.includes(props.active))return <div className="settingsIndex" ref={index}>
   <SettingsChoices {...props} active="" onSelect={key=>{
     if(!props.onSelect(key))return false;
     position.current=window.scrollY;returnTo.current=key;navigating.current=true;setDetail(true);return true;
   }}/>
 </div>;
 return <><button type="button" className="settingsBack" ref={back} translate="no" onClick={()=>{
   if(!onBack())return;
   navigating.current=true;setDetail(false);
 }}><ArrowLeft size={18} aria-hidden="true"/>{props.language==="en"?"All settings":"Todas las configuraciones"}</button>{children}</>;
}
