"use client";
import {AppModuleBoundary} from "./presentation-loading";
import { useEffect, type ComponentProps } from 'react';
import {useReservationPeriod} from './use-reservation-period';
import {useRememberedView} from './use-remembered-view';
import {ReservationViewSwitch} from './reservation-view-switch';
import {ReservationReceiptProvider} from './reservation-receipt-action';
import { ReservationsEnhanced } from './reservations-enhanced';
import type { FloorCreateSeed, FloorReservation, EventArea } from '@/lib/floor-plan';
import { FloorPlan } from './floor-plan';
import { useAppPreferences } from './app-preferences';
import { confirmDiscardChanges } from '@/lib/unsaved-changes';
type WorkspaceProps = Omit<ComponentProps<typeof ReservationsEnhanced>, 'period' | 'panelDate'>&{configureTables?:()=>void;viewRequest?:{view:"list"|"floor";sequence:number};eventAreas?:EventArea[];onAreaCreated?:(area:EventArea)=>void;canManageLayout?:boolean;onCreateFromFloor?:(seed:FloorCreateSeed)=>void;onEditFromFloor?:(id:string)=>void;onQuoteFromFloor?:(id:string)=>void;onDeleteFromFloor?:(reservation:FloorReservation)=>void};

export function ReservationsWorkspace(props: WorkspaceProps) {
  return <RestaurantReservations key={props.restaurantId} {...props}/>;
}

function RestaurantReservations({configureTables,viewRequest,eventAreas=[],onAreaCreated,canManageLayout=false,onCreateFromFloor,onEditFromFloor,onQuoteFromFloor,onDeleteFromFloor,...props}: WorkspaceProps) {
  const focusedDay = props.focusedReservationId ? props.focusedReservationDate : null;
  const period = useReservationPeriod(focusedDay);
  const { setDate, setMode } = period;
  useEffect(() => {
    if (focusedDay) { setDate(focusedDay); setMode('single'); }
  }, [props.focusedReservationId, focusedDay, setDate, setMode]);
  function selectMapDay(day: string) {
    if (day !== period.navigationDate && props.focusedReservationId) props.clearFocusedReservation?.();
    setDate(day);
    setMode('single');
  }
  const {language}=useAppPreferences(),en=language==='en';
  const [view,setView]=useRememberedView(`unomesa:${props.restaurantId}:reservations-view`,['list','floor'] as const,'list');
  useEffect(()=>{if(viewRequest)setView(viewRequest.view)},[viewRequest]);
  useEffect(()=>{if(props.focusedReservationId)setView('list')},[props.focusedReservationId]);
  return <ReservationReceiptProvider key={props.restaurantId} restaurantId={props.restaurantId}><div className="moduleStack">
    <ReservationViewSwitch view={view} en={en} onChange={next=>{if(confirmDiscardChanges())setView(next)}}/>
    <AppModuleBoundary key={view} en={en}>{view==='list'?<ReservationsEnhanced {...props} period={period}/>:<FloorPlan daySelection={{date: period.navigationDate, onChange: selectMapDay}} configureTables={configureTables} renderDayReservations={date=><AppModuleBoundary key={date} en={en}><ReservationsEnhanced {...props} period={period} panelDate={date} focusedReservationId={null} focusedReservationDate={null} newlyCreated={false}/></AppModuleBoundary>} onBackToList={()=>setView('list')} eventAreas={eventAreas} onAreaCreated={onAreaCreated} onCreate={onCreateFromFloor} onEdit={onEditFromFloor} onQuote={onQuoteFromFloor} onDelete={onDeleteFromFloor} canDelete={!!props.canDelete} openQuote={props.openQuote} key={props.restaurantId} restaurantId={props.restaurantId} restaurantName={props.restaurantName} canEdit={!!props.canEdit} canManageLayout={canManageLayout} preferences={props.preferences} timeFormat={props.preferences?.time_format} refreshToken={props.refreshToken}/>}</AppModuleBoundary>
  </div></ReservationReceiptProvider>;
}
