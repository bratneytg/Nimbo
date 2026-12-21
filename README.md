# ☁ Nimbo · Copiloto de arquitectura AWS

Nimbo escucha una conversación en tiempo real (reunión con un cliente, daily del equipo, una llamada de soporte…), detecta las problemáticas técnicas que van saliendo y propone el servicio o las opciones de servicios de AWS adecuados. Cuando eliges una opción, se añade al **esquema gráfico** y al **esquema lógico**, que se guardan en el servidor y se ven a la vez en todos los dispositivos conectados a la sesión.

- **Web** (PWA instalable) y **Android** (app nativa con reconocimiento de voz del sistema).
- **Motor híbrido**: reglas instantáneas y gratuitas + IA (Claude) opcional para lo que las reglas no ven.
- **Sesiones** guardadas en el servidor; abre la misma sesión en el móvil (escucha) y en el PC (pantalla grande).
- **Estimación de la factura mensual** en directo (pequeño/medio/grande), con el coste que añade cada opción antes de elegirla.
- Exporta a **PNG, SVG, Mermaid, Markdown** (informe con contexto, requisitos, decisiones y preguntas) y **JSON**.

## Cómo se usa

1. Pulsa el micrófono naranja y habla con normalidad (o pulsa **▶ Demo** para ver una conversación simulada).
2. A la derecha aparecen tarjetas con la problemática detectada, la frase que la originó y 1–3 opciones ordenadas (la recomendada en verde, con coste orientativo, pros y contras).
3. Pasa el ratón por una opción: el esquema muestra **en naranja punteado** cómo quedaría. Haz clic y se integra con sus conexiones.
4. En la pestaña **Lógico** tienes el contexto, requisitos, restricciones, decisiones tomadas y las **preguntas clave** que conviene hacer al cliente.
5. Toca cualquier caja del esquema para ver qué es, por qué está ahí o quitarla. Con **＋ Servicio** añades piezas a mano.

## ¿IA sí o no? (evaluación)

| | Solo reglas | Reglas + IA (recomendado) |
|---|---|---|
| Latencia | Instantánea, incluso antes de terminar la frase | Reglas al instante + IA cada 12 s como mucho |
| Coste | 0 € | Del orden de medio dólar por hora de reunión con Haiku (según tarifa vigente) |
| Cobertura | ~30 problemáticas y ~70 servicios conocidos | Cualquier problemática, matices y contexto |
| Esquema lógico | Requisitos y decisiones | + resumen del contexto, restricciones y preguntas personalizadas |
| Privacidad | Todo queda en tu servidor | El texto de la conversación se envía a la API |

Por eso Nimbo usa las dos capas: las **reglas** responden al momento y gratis (la sugerencia aparece mientras aún se está hablando) y la **IA** pasa cada cierto tiempo para detectar lo que las reglas no cubren y redactar el esquema lógico. La IA solo se llama cuando hay al menos `AI_MIN_WORDS` palabras nuevas o las reglas han detectado algo, y nunca más de una vez cada `AI_MIN_INTERVAL_SEC` segundos. Con los valores por defecto (12 s) son como máximo unas 300 llamadas por hora de conversación continua; subir `AI_MIN_INTERVAL_SEC` reduce el gasto a cambio de algo menos de reactividad. Se puede pausar desde la píldora «IA» de la cabecera, y la sesión muestra los tokens consumidos.

> Sobre la voz: en el navegador se usa la Web Speech API de Chrome/Edge (el audio lo procesa Google); en Android, el reconocedor del sistema. Si más adelante quieres que todo quede en tu servidor, el siguiente paso sería Whisper local (faster-whisper) recibiendo audio por WebSocket.

## Arranque en local

```bash
npm install
cp .env.example .env    # edita la contraseña y, si quieres IA, ANTHROPIC_API_KEY
npm start               # http://localhost:8760
```

El micrófono del navegador exige **HTTPS** (o `localhost`).

## Servidor Ubuntu (Docker + Tailscale)

```bash
git clone https://github.com/<tu-usuario>/Nimbo.git && cd Nimbo
cp .env.example .env && nano .env
docker compose up -d --build
# Publicarlo en Internet con HTTPS en una subruta del puerto 443 de Funnel:
sudo tailscale funnel --bg --set-path /nimbo http://127.0.0.1:8760
# Actualización automática desde GitHub cada 10 min:
(crontab -l; echo "*/10 * * * * $PWD/deploy/autoupdate.sh >> $HOME/nimbo-update.log 2>&1") | crontab -
```

El servidor responde tanto en `/` como en `/nimbo/` (`BASE_PATH`), así que funciona con o sin subruta. Los datos se guardan en `./data/sessions/*.json`.

## App Android

El proyecto está en `android/` (Kotlin, sin dependencias externas, Android 10+). La app carga la web del servidor y aporta:

- reconocimiento de voz nativo y continuo (el WebView no soporta dictado web),
- pantalla encendida mientras escucha,
- exportaciones guardadas en **Descargas**,
- opción «Cambiar servidor (app)» en el menú ⇩.

**Compilar sin instalar nada:** al subir el repo a GitHub, el workflow `.github/workflows/android.yml` genera el APK en *Actions → APK Android → Artifacts*. Si defines la variable de repositorio `NIMBO_SERVER` (p. ej. `https://hub.tu-red.ts.net/nimbo/`), la app ya viene apuntando a tu servidor.

**Con Android Studio:** abre la carpeta `android/` y pulsa *Run*.

## Simulador 3D y análisis animado

La vista **3D** convierte el esquema en una ciudad: el tráfico circula entre servicios, los que no dan abasto se ponen rojos y el panel explica qué falla y cómo arreglarlo. Se puede multiplicar el tráfico hasta ×100, apagar la zona A, lanzar un ataque o tirar un servicio. **Retos** propone casos tipo examen que se corrigen con la propia simulación.

- `shared/sim.js` es el motor. Capacidades, tiempos y cuotas son aproximaciones para comparar opciones, no sustituyen a una prueba de carga.
- `public/sim3d.js` dibuja la ciudad con Three.js (incluido en `public/vendor`, solo se carga al abrir la vista).
- `public/analysis.js` anima el análisis con datos reales: palabras detectadas, patrones comparados, servicios candidatos y, con IA, los servicios según llegan de Claude.
- `npm test` comprueba el motor y que en cada reto solo pase la opción correcta.

## Estructura

```
server/src/index.js   API REST + WebSocket, sesiones, orquestación reglas/IA
server/src/rules.js   motor de reglas (detección instantánea)
server/src/ai.js      analista con Claude (JSON estructurado y validado)
shared/kb.js          base de conocimiento: categorías, servicios y problemáticas AWS
shared/graph.js       modelo del esquema, conexiones automáticas, disposición y render SVG
public/               cliente web (HTML/CSS/JS sin compilación)
android/              app Android
```

Para ampliar el conocimiento basta con añadir entradas a `PROBLEMS` o `SERVICES` en `shared/kb.js`: los disparadores son expresiones regulares sobre texto sin tildes y en minúsculas.
