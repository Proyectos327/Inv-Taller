# Sistema de Control de Inventario — Taller de Computación (Arquitectura Modular Corregida)

## Estructura Modular de Archivos

### Formularios Independientes (`js/forms/`)
Cada formulario cuenta con su propio módulo aislado para facilitar mantenimiento, validaciones y depuración sin afectar las vistas ni la lógica de sincronización:
- `js/forms/form-pieza.js`: Modal de registro y edición de piezas individuales (sincronización de serial/cantidad, validación cruzada de seriales únicos en todo el sistema, bloqueo de doble envío y modo solicitud para técnicos).
- `js/forms/form-equipo.js`: Modal de registro y edición de equipos completos y sus filas dinámicas de componentes internos (validación de seriales del chasis y de cada pieza interna contra todo el inventario, bloqueo de doble envío y limpieza al cerrar).
- `js/forms/form-solicitud.js`: Modal de revisión, comparación lado a lado y aprobación/rechazo de solicitudes por parte del Administrador (validación de existencia del registro y protección contra despieces duplicados).

### Vistas y Controladores (`js/`)
- `js/app.js`: Punto de entrada principal y enlace de pestañas.
- `js/auth.js`: Autenticación por sesión, verificación de perfil en Firestore y limpieza de estado al cerrar sesión.
- `js/state.js`: Estado global compartido, prefijos por categoría/equipo y utilidades de navegación.
- `js/sync.js`: Sincronización en tiempo real con Firestore y caché local.
- `js/view-general.js`: Vista consolidada de piezas sueltas + piezas instaladas en equipos y KPIs.
- `js/view-piezas.js`: Tabla, filtros, ajuste de stock y eliminación de piezas individuales.
- `js/view-equipos.js`: Tabla, filtros, vista de detalle y solicitud/ejecución de despiece.
- `js/requests.js`: Bandeja de solicitudes de edición, alertas de administrador y prevención de solicitudes pendientes duplicadas.
- `js/audit.js`: Bitácora de auditoría.
- `js/export.js`: Exportación a CSV.
- `js/utils.js`: Generador de códigos aleatorios, sanitización HTML, notificaciones toast y audio.

### Estilos (`css/`)
- `css/variables.css`: Paleta de colores, tipografía y clases utilitarias.
- `css/layout.css`: Login, barra superior, pestañas, contenedores y estructura de modales.
- `css/components.css`: Botones, tablas, controles de formularios, tarjetas KPI y toasts.
