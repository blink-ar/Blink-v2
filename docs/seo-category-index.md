# Índice de paginación para categorías SEO

El HTML y el endpoint JSON ordenan el catálogo por descuento, cantidad de beneficios, nombre e ID de comercio. El ID desempata al cruzar páginas. Un índice que termina en el nombre no puede resolver todo ese orden: MongoDB tiene que ordenar en memoria antes de aplicar el desplazamiento, y las páginas profundas pueden devolver 500.

`category_seo_rank_v2` empieza por la categoría y continúa con el mismo orden de la consulta, incluido el ID. Es parcial: sólo incluye comercios con al menos un beneficio. No cambia qué comercios aparecen ni su orden, y no requiere borrar el índice anterior.

- Inspección sin cambios: `node scripts/ensure-category-seo-index.mjs`, con `MONGODB_URI_READ_ONLY`.
- Creación explícita e idempotente: `node scripts/ensure-category-seo-index.mjs --apply`, con `MONGODB_URI` habilitada para crear índices. La base predeterminada es `benefitsV3`; se puede indicar otra con `MONGODB_DB_NAME`. Ejecutar como mantenimiento, no desde el deploy ni desde una petición web.
- Verificar en MongoDB que el plan ganador de una página profunda usa el índice sin una etapa `SORT`. Después contrastar HTML y JSON: primera página, segunda, última según `totalPages` sin «Siguiente» y posterior con 404. Repetir en dos categorías. No fijar el número de la última página en un test de producción.
