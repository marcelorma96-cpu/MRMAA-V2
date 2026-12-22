"use client";

import {useEffect, useId, useRef, useState} from "react";
import {createPortal} from "react-dom";
import {nativeStore} from "@/lib/store-native";
import {isPlan, planFor} from "@/lib/plans";
import {roleLabel} from "@/lib/team-access";
import css from "./ios-access-guide.module.css";

type Props = {en: boolean; plan?: string; role?: string; menu?: boolean};

// Informational only. No authentication, entitlement, checkout or support actions.
export function IOSAccessGuide({en, plan, role, menu}: Props) {
  const [ios, setIOS] = useState(false);
  const modal = useRef<HTMLDialogElement>(null);
  const title = useId();
  useEffect(() => { setIOS(nativeStore() === "apple"); }, []);
  if (!ios) return null;
  const t = (es: string, english: string) => en ? english : es;
  const heading = t("Funciones y acceso", "Features and access");
  const member = role === "soporte_editor" ? t("Soporte con edición", "Support with editing access")
    : role === "soporte_lectura" ? t("Soporte de lectura", "Read-only support")
    : role ? roleLabel(role === "admin" ? "administrador" : role, en) : "";
  const current = member && isPlan(plan) ? planFor(plan) : null;
  const canReadReports = current?.reports && (role === "admin" || role === "administrador");
  return <>
    <button type="button" translate="no" className={menu ? css.menu : css.link}
      aria-haspopup="dialog" onClick={() => {
        const el = modal.current;
        if (el && !el.open) { el.showModal(); el.scrollTop = 0; }
      }}>{heading}</button>
    {createPortal(
      <dialog role="dialog" aria-modal="true" aria-labelledby={title} ref={modal}
        className={css.sheet} translate="no" lang={en ? "en" : "es"} data-menu-swipe="off"
        onKeyDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
        <header>
          <h2 id={title}>{heading}</h2>
          <button type="button" onClick={() => modal.current?.close()}>{t("Cerrar", "Close")}</button>
        </header>
        <div>
          {current && <section className={css.current}>
            <strong>{t("Tu acceso", "Your access")} · {current.name} · {member}</strong>
            {!current.schedules && <p>{t("Horarios está disponible en Intermediate y Advanced.", "Schedules is available on Intermediate and Advanced.")}</p>}
            {!canReadReports && <p>{t("Reportes requiere el plan Advanced y el rol de administrador.", "Reports requires the Advanced plan and an administrator role.")}</p>}
          </section>}
          <h3>{t("Qué incluye cada plan", "What each plan includes")}</h3>
          <p><strong>Basic</strong> · {t("Reservas, mapa de mesas, clientes y cotizaciones.", "Reservations, floor plan, customers and quotes.")}</p>
          <p><strong>Intermediate</strong> · {t("Incluye Basic y agrega empleados y horarios.", "Includes Basic and adds staff and schedules.")}</p>
          <p><strong>Advanced</strong> · {t("Incluye Intermediate y agrega reportes para administradores.", "Includes Intermediate and adds reports for administrators.")}</p>
          <h3>{t("Permisos del equipo", "Team permissions")}</h3>
          <p>{t("Los permisos dependen de tu rol en cada sucursal. Un administrador gestiona el equipo en Configuración → Usuarios y accesos. Los perfiles de solo lectura permiten consultar datos sin modificarlos.", "Your role at each location determines what you can do. An administrator manages the team in Settings → Users and access. Read-only members can view records without editing them.")}</p>
          <h3>{t("Prueba gratuita y suscripción", "Free trial and subscription")}</h3>
          <p>{t("La prueba gratuita del restaurante termina sin cobro automático. Si vence sin un plan activo, el acceso al restaurante se restringe. El propietario puede revisar sus opciones en esa pantalla o en Más → Configuración → Suscripción.", "The restaurant trial ends without an automatic charge. Access is restricted if the trial ends without an active plan. The owner can check subscription options there or in More → Settings → Subscription.")}</p>
          <p>{t("Para una sucursal hay opciones mensuales y anuales de los tres planes. Para dos, tres o cuatro sucursales hay paquetes Advanced mensuales. El App Store muestra los precios y la disponibilidad.", "For one location, all three plans have monthly and annual options. For two, three or four locations, Advanced has monthly packages. The App Store provides prices and availability.")}</p>
          <p>{t("Solo el propietario puede contratar el plan. Los restaurantes con acceso de cortesía no requieren compra. Una suscripción existente se gestiona con el proveedor original. Para recuperar una compra de Apple, entra al restaurante original y abre Suscripción → Ayuda con una compra → Restaurar compras.", "Only the owner can subscribe. Complimentary accounts need no purchase. Existing subscriptions are managed by the original provider. To recover an Apple purchase, open the original restaurant and go to Subscription → Help with a purchase → Restore purchases.")}</p>
          <h3>{t("Acceso de soporte", "Support access")}</h3>
          <p>{t("En Configuración → Soporte, un administrador puede autorizar lectura o edición por 24 horas y revocar el permiso antes. El personal autorizado de UnoMesa inicia sesión en un panel de solicitudes separado. Solo puede entrar a tu restaurante con un permiso vigente. Las solicitudes de eliminación de cuenta se revisan por separado y no dan acceso al restaurante.", "In Settings → Support, an administrator can grant viewing or editing access for 24 hours and revoke it sooner. Authorized UnoMesa staff sign in to a separate support requests workspace. They can enter your restaurant only while permission is active. Account deletion requests are reviewed separately and do not grant restaurant access.")}</p>
        </div>
      </dialog>, document.body)}
  </>;
}
