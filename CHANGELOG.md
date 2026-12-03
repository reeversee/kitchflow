# Changelog

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/). Versionado semántico.

## [0.1.0] — 2026-12-03
### Añadido
- Base del proyecto: React 19, Vite 8, TypeScript 7 estricto, Tailwind 4, React Router 8,
  TanStack Query 5, React Hook Form + Zod 4, i18next (español e italiano).
- Sistema de diseño KitchFlow (tokens claro/oscuro AA, componentes accesibles), logotipo e iconos PWA.
- PWA instalable con actualización controlada, aviso sin conexión e instrucciones por plataforma.
- Multirrestaurante: perfiles, restaurantes, membresías con roles (admin, jefe de cocina, cocinero),
  invitaciones con código de un solo uso, alta solo por invitación, recuperación de contraseña con
  código emitido en la app, auditoría, RLS y RPC seguras.
- Pantallas de autenticación, configuración inicial, dashboard, equipo, invitaciones,
  configuración del restaurante y perfil.
- Pruebas: unitarias, seguridad de base de datos sobre PGlite, E2E con Playwright. CI en GitHub Actions.
- Documentación: producto, arquitectura, base de datos, permisos, seguridad, privacidad, diseño,
  pruebas, despliegue, copias, costes, decisiones, hoja de ruta, mantenimiento y guía de uso.
### Seguridad
- Correcciones de la revisión independiente de Codex (8 hallazgos; 7 corregidos, 1 aceptado con
  mitigación). Ver `docs/PROJECT_STATUS.md`.
