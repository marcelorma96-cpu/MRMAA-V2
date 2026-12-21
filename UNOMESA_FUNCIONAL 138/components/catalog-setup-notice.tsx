export function CatalogSetupNotice({ es, en, english, configure }: {
  es: string; en: string; english: boolean; configure?: () => void;
}) {
  return <p className="moduleNotice" translate="no">
    {english ? en : es}{" "}
    {configure ? <button type="button" className="secondary" onClick={configure}>
      {english ? "Configure" : "Configurar"}
    </button> : (english ? "Ask your administrator to configure this." : "Solicita la configuración a tu administrador.")}
  </p>;
}
