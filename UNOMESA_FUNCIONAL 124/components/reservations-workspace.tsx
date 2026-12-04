"use client";
import {AppModuleBoundary} from "./presentation-loading";
import { useEffect, type ComponentProps } from 'react';
import {useRememberedView} from './use-remembered-view';
import {ReservationViewSwitch} from './reservation-view-switch';
import {ReservationReceiptProvider} from './reservation-receipt-action';
import { ReservationsEnhanced } from './reservations-enhanced';
import type { FloorCreateSeed, FloorReservation, EventArea } from '@/lib/floor-plan';
import { FloorPlan } from './floor-plan';
import { useAppPreferences } from './app-preferences';
import { confirmDiscardChanges } from '@/lib/unsaved-changes';
export function ReservationsWorkspace({configureTables,viewRequest,eventAreas=[],onAreaCreated,canManageLayout=false,onCreateFromFloor,onEditFromFloor,onQuoteFromFloor,onDeleteFromFloor,...props}:ComponentProps<typeof ReservationsEnhanced>&{configureTables?:()=>void;viewRequest?:{view:"list"|"floor";sequence:number};eventAreas?:EventArea[];onAreaCreated?:(area:EventArea)=>void;canManageLayout?:boolean;onCreateFromFloor?:(seed:FloorCreateSeed)=>void;onEditFromFloor?:(id:string)=>void;onQuoteFromFloor?:(id:string)=>void;onDeleteFromFloor?:(reservation:FloorReservation)=>void}) {
  const {language}=useAppPreferences(),en=language==='en';
  const [view,setView]=useRememberedView(`unomesa:${props.restaurantId}:reservations-view`,['list','floor'] as const,'list');
  useEffect(()=>{if(viewRequest)setView(viewRequest.view)},[viewRequest]);
  useEffect(()=>{if(props.focusedReservationId)setView('list')},[props.focusedReservationId]);
  return <ReservationReceiptProvider key={props.restaurantId} restaurantId={props.restaurantId}><div className="moduleStack">
    <ReservationViewSwitch view={view} en={en} onChange={next=>{if(confirmDiscardChanges())setView(next)}}/>
    <AppModuleBoundary key={view} en={en}>{view==='list'?<ReservationsEnhanced {...props}/>:<FloorPlan configureTables={configureTables} renderDayReservations={date=><AppModuleBoundary key={date} en={en}><ReservationsEnhanced {...props} panelDate={date} focusedReservationId={null} focusedReservationDate={null} newlyCreated={false}/></AppModuleBoundary>} onBackToList={()=>setView('list')} eventAreas={eventAreas} onAreaCreated={onAreaCreated} onCreate={onCreateFromFloor} onEdit={onEditFromFloor} onQuote={onQuoteFromFloor} onDelete={onDeleteFromFloor} canDelete={!!props.canDelete} openQuote={props.openQuote} key={props.restaurantId} restaurantId={props.restaurantId} restaurantName={props.restaurantName} canEdit={!!props.canEdit} canManageLayout={canManageLayout} preferences={props.preferences} timeFormat={props.preferences?.time_format} refreshToken={props.refreshToken}/>}</AppModuleBoundary>
  </div></ReservationReceiptProvider>;
}
