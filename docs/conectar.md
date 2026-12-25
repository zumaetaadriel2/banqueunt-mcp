# Conecta BanqueUNT con tu asistente de IA

Practica con las preguntas de BanqueUNT desde el chat: pide un simulacro, responde y recibe la corrección con
explicaciones. Necesitas una cuenta de [BanqueUNT](https://banqueunt.com) con acceso a algún curso. No hay que
instalar nada.

La dirección que vas a pegar es:

```text
https://banqueunt-mcp.zumaetaadriel2.workers.dev/mcp
```

## Claude (recomendado)

Funciona también con el plan gratuito, que permite un conector personalizado. Hazlo desde la computadora:

1. Entra a [claude.ai](https://claude.ai) y abre **Personalización → Conectores**.
2. Elige **Añadir → Añadir conector personalizado**.
3. En el nombre escribe `BanqueUNT`, pega la dirección de arriba y confirma.
4. Haz clic en **Conectar**. Se abre la página de BanqueUNT.
5. Escribe el correo y la contraseña de tu cuenta de BanqueUNT, espera la verificación de seguridad y pulsa
   **Conectar**.

Los nombres del menú pueden variar un poco según la versión de Claude.

## Claude Code

```bash
claude mcp add --transport http banqueunt https://banqueunt-mcp.zumaetaadriel2.workers.dev/mcp
```

Después abre `/mcp`, elige `banqueunt` y luego **Authenticate**.

## Otros asistentes

Sirve cualquiera que acepte servidores MCP remotos con inicio de sesión OAuth: agrega la misma dirección como
servidor HTTP. Todavía no lo hemos probado en Cursor, VS Code, ChatGPT ni Gemini.

## Qué puedes pedirle

- «¿Qué cursos tengo en BanqueUNT y cuántas preguntas hay?»
- «Hazme un simulacro de 10 preguntas de Cardiología de Medicina II»
- «1 A, 2 C, 3 B…» para responder, y te corrige
- «¿Qué temas debo repasar?»
- «Hazme un simulacro con mis temas débiles»

## Si algo falla

| Lo que ves                                    | Qué hacer                                                                                                                  |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| «No se pudo conectar» en Claude               | Cierra la ventana y vuelve a pulsar **Conectar**. También sale si pulsaste **Cancelar**                                    |
| «Correo o contraseña incorrectos»             | Comprueba que entras con esos datos en [banqueunt.com](https://banqueunt.com). Si no, recupera ahí tu contraseña           |
| «No se completó la verificación de seguridad» | Espera a que termine la verificación y vuelve a intentarlo. Si sigue, desactiva los bloqueadores de anuncios en esa página |
| «Demasiados intentos fallidos»                | Espera 15 minutos                                                                                                          |
| «Tu cuenta no tiene acceso a ningún curso»    | Tu cuenta no tiene cursos asignados o está inactiva. Consulta con BanqueUNT                                                |
| No aparece un curso que te acaban de dar      | Puede tardar una hora. Para verlo ya, desconecta BanqueUNT y vuelve a conectarlo                                           |
| «Tope diario alcanzado»                       | Son 300 preguntas al día. Se reinicia a medianoche, hora de Perú                                                           |

## Lo que conviene saber

- **Tu contraseña** solo se usa para iniciar sesión en BanqueUNT. Ni Claude ni este servidor la guardan.
- **Tu progreso aquí es aparte** del que ves en la web de BanqueUNT.
- **Están todas las preguntas de la web, menos las que tienen imagen.**
- Muchas claves no son oficiales y muchas explicaciones se elaboraron con IA. El asistente te avisa cuando es
  así: compáralas con tu bibliografía.
