# Piloto: convertir impresiones de comercios en clics

El 3/12/2026, Web en Search Console: 32 clics / 3.342 impresiones. Las fichas de comercios representaron 28 clics y 3.279 impresiones con filtro de URL. Del 29/11 al 5/12, `/comercios/` tuvo 84 clics / 14.557 impresiones contra 23 / 3.633 la semana anterior. No se atribuye este crecimiento a un despliegue.

## Cohortes fijas

| Grupo | URL canónica (sufijo desde /comercios/) | Observación previa |
| --- | --- | --- |
| Piloto | coto--merchant_69a6ed2cb7ff0ecb9e33b0ee | 0 clics / 29 impresiones, 3/12 |
| Piloto | neumaticos-20-de-junio--merchant_6a4d0dc74551fd2c0df32d7f | 0 / 26, 3/12 |
| Piloto | pcshow-computacion--merchant_6af7a9adf86a5aa67cb266ed | 0 / 18, 3/12 |
| Referencia | supermercados-vea--merchant_69fa186dd1208936f221d51c | 1 / 35, 29/11–5/12 |
| Referencia | juliette-cafe-de-especialidad--merchant_6a4d0dd74551fd2c0df39b23 | 1 / 31, 29/11–5/12 |
| Referencia | carniceria-los-hermanos-brynkier--merchant_6a4d0dd74551fd2c0df3992e | 1 / 57, 29/11–5/12 |

Estos datos sirven para priorizar, no para comparar cohortes: la ventana es distinta. Las seis fichas mostraron promociones activas al elegirlas el 7/12. No se incluyeron fichas sin oferta, como Ansar Satelital, Bermudez Repuestos o Comodoro Válvulas.

- Variante: título y descripción centrados en la búsqueda por comercio y en cómo usar la promo. Mismos metadatos en HTML y React. Sin porcentajes, bancos o sucursales asumidos; si no queda al menos una oferta no-sorteo con fecha válida y explícita, vuelve al texto anterior. No cambia indexabilidad, URL, H1, contenido, datos ni cantidad de consultas al backend.
- Antes de publicar, guardar el comparativo **por URL exacta**, no por consulta: 14 días completos previos a la fecha de promoción. Registrar clics, impresiones, CTR ponderado y posición de ambos grupos. Mantener Argentina/Web; celular como diagnóstico, no como otro conjunto de pruebas. Mantener una lectura del sitio entero y `/comercios/` como contexto.
- Registrar fecha de publicación y comprobar metadatos en producción y rastreo posterior. Comparar ventanas completas de 7 y 14 días desde que hay evidencia de rastreo; excluir días incompletos. Separar la renovación de promos y cambios fuertes de posición, y observar si Google muestra otro texto.
- Ampliar solo si el CTR mejora frente a la misma base y al grupo de referencia, sin caída de exposición o deterioro material de posición. No declarar ganador por uno o dos clics; si una cohorte no reúne al menos 200 impresiones o el efecto depende de una sola URL, prolongar la prueba. Referencia no aleatoria: resultado orientativo, no prueba causal.
- Restauración: quitar los tres IDs del conjunto o revertir la PR. No se modifican datos, sitemap, canónicos ni robots.

## Línea de base guardada (Web, Argentina, 22/11–05/12)

| Ficha | Clics | Impresiones | Posición |
| --- | ---: | ---: | ---: |
| Coto | 0 | 51 | 28,5 |
| Neumáticos 20 de Junio | 0 | 115 | 8,9 |
| PCShow Computación | 0 | 34 | 9,0 |
| Vea | 1 | 45 | 17,0 |
| Juliette | 1 | 7 | 11,6 |
| Brynkier | 0 | 10 | 3,6 |

Total por URL: 0/200 en piloto y 2/62 en referencia. Global Web del mismo período para diagnóstico: 1/262 en piloto y 3/154 en referencia. El control argentino es chico y las posiciones iniciales difieren; no extrapolar pronto ni evaluar Coto como si estuviera en primera página. Guardar igualmente los días completos adicionales previos a la publicación si se posterga el piloto.
