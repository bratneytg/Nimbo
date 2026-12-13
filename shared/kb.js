/*
 * Nimbo · Base de conocimiento AWS
 * Compartida entre servidor (require) y navegador (window.NimboKB).
 *
 * - CATEGORIES: columnas del esquema gráfico.
 * - SERVICES:   catálogo de servicios (id, nombre, categoría, abreviatura, coste orientativo,
 *               a qué suele conectarse y alias para detectarlos en la conversación).
 * - PROBLEMS:   problemáticas típicas con sus disparadores (texto normalizado, sin tildes)
 *               y las opciones de solución que se ofrecen.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NimboKB = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CATEGORIES = [
    { id: 'edge',    name: 'Usuarios y Edge',      color: '#8B5CF6', col: 0 },
    { id: 'net',     name: 'Entrada y Red',        color: '#3B82F6', col: 1 },
    { id: 'compute', name: 'Cómputo',              color: '#F59E0B', col: 2 },
    { id: 'integ',   name: 'Integración',          color: '#EC4899', col: 3 },
    { id: 'data',    name: 'Datos y Almacenamiento', color: '#10B981', col: 4 },
    { id: 'ops',     name: 'Seguridad, Observabilidad y Operación', color: '#64748B', band: true }
  ];

  // to: ids de servicio o categorías a las que el servicio suele llamar (flujo de datos)
  // guard: ids a los que "protege / se asocia" (línea punteada)
  const S = (id, name, cat, abbr, cost, desc, opts = {}) =>
    ({ id, name, cat, abbr, cost, desc, to: opts.to || [], guard: opts.guard || [], aliases: opts.aliases || [] });

  const SERVICES = [
    // ── Edge
    S('users', 'Usuarios', 'edge', '👥', '', 'Clientes, navegadores y apps móviles', { to: ['route53', 'cloudfront', 'globalacc', 'apigw', 'apigwws', 'appsync', 'alb', 'cognito', 'ivs', 'iotcore', 'apprunner'] }),
    S('onprem', 'Centro de datos on‑premise', 'edge', '🏢', '', 'Infraestructura propia fuera de AWS', { to: ['vpn', 'dx'], aliases: ['on ?prem', 'centro de datos (propio|local)', 'cpd', 'servidores propios', 'oficina'] }),
    S('route53', 'Route 53', 'edge', 'R53', '$', 'DNS gestionado, enrutado por latencia y failover', { to: ['cloudfront', 'globalacc', 'alb', 'apigw', 'apprunner'], aliases: ['route ?53', 'dns'] }),
    S('cloudfront', 'CloudFront', 'edge', 'CF', '$', 'CDN global: caché en el borde, HTTPS, menor latencia', { to: ['s3', 'alb', 'apigw', 'mediaconvert'], aliases: ['cloud ?front', 'cdn'] }),
    S('globalacc', 'Global Accelerator', 'edge', 'GA', '$$', 'IPs anycast y red troncal de AWS para TCP/UDP', { to: ['alb'], aliases: ['global accelerator'] }),
    S('ivs', 'Interactive Video Service', 'edge', 'IVS', '$$', 'Streaming de vídeo en directo de baja latencia', { aliases: ['\\bivs\\b'] }),

    // ── Entrada / Red
    S('alb', 'Application Load Balancer', 'net', 'ALB', '$', 'Balanceo HTTP/HTTPS entre instancias o contenedores', { to: ['ec2asg', 'ecs', 'eks', 'lambda'], guard: ['cognito'], aliases: ['\\balb\\b', 'load balancer', 'balanceador'] }),
    S('nlb', 'Network Load Balancer', 'net', 'NLB', '$', 'Balanceo TCP/UDP de altísimo rendimiento', { to: ['ec2asg', 'ecs', 'eks'], aliases: ['\\bnlb\\b', 'network load balancer'] }),
    S('apigw', 'API Gateway (REST/HTTP)', 'net', 'APIGW', '$', 'APIs gestionadas con throttling, auth y caché', { to: ['lambda', 'ecs', 'sqs', 'stepfn'], guard: ['cognito'], aliases: ['api ?gateway'] }),
    S('apigwws', 'API Gateway WebSocket', 'net', 'WS', '$', 'Conexiones bidireccionales en tiempo real', { to: ['lambda', 'dynamodb'], aliases: ['websocket'] }),
    S('appsync', 'AppSync', 'net', 'GQL', '$$', 'GraphQL gestionado con suscripciones en tiempo real', { to: ['lambda', 'dynamodb', 'aurora'], guard: ['cognito'], aliases: ['appsync', 'graphql'] }),
    S('vpn', 'Site‑to‑Site VPN', 'net', 'VPN', '$', 'Túnel IPsec cifrado entre tu red y la VPC', { to: ['ec2asg', 'ecs', 'rds', 'aurora'], aliases: ['\\bvpn\\b', 'tunel'] }),
    S('dx', 'Direct Connect', 'net', 'DX', '$$$', 'Conexión física dedicada a AWS', { to: ['ec2asg', 'ecs', 'rds', 'aurora'], aliases: ['direct connect'] }),
    S('cognito', 'Cognito', 'net', 'COG', '$', 'Registro, login, MFA y federación (Google, Apple…)', { aliases: ['cognito'] }),

    // ── Cómputo
    S('lambda', 'Lambda', 'compute', 'λ', '$', 'Funciones serverless, pago por invocación', { to: ['data', 'integ', 'bedrock', 'sagemaker', 'rekognition', 'transcribe', 'ses', 'pinpoint'], guard: ['secrets'], aliases: ['lambda', 'funciones? serverless'] }),
    S('ecs', 'ECS Fargate', 'compute', 'ECS', '$$', 'Contenedores sin gestionar servidores', { to: ['data', 'integ', 'bedrock', 'sagemaker', 'rekognition', 'transcribe', 'ses', 'efs'], guard: ['secrets'], aliases: ['\\becs\\b', 'fargate'] }),
    S('eks', 'EKS (Kubernetes)', 'compute', 'EKS', '$$$', 'Kubernetes gestionado', { to: ['data', 'integ', 'bedrock', 'sagemaker', 'rekognition', 'transcribe', 'efs'], guard: ['secrets'], aliases: ['\\beks\\b', 'kubernetes', 'k8s'] }),
    S('ec2asg', 'EC2 + Auto Scaling', 'compute', 'EC2', '$$', 'Máquinas virtuales que escalan según la carga', { to: ['data', 'integ', 'bedrock', 'sagemaker', 'rekognition', 'transcribe', 'ses', 'efs'], guard: ['secrets'], aliases: ['\\bec2\\b', 'auto ?scaling', 'maquinas? virtuales?', 'instancias?'] }),
    S('apprunner', 'App Runner', 'compute', 'AR', '$$', 'Despliega un contenedor o repo como web sin configurar nada', { to: ['data', 'integ'], aliases: ['app ?runner'] }),
    S('stepfn', 'Step Functions', 'compute', 'SFN', '$', 'Orquestación de flujos y sagas con reintentos', { to: ['lambda', 'ecs', 'dynamodb', 'sqs', 'sns', 'bedrock'], aliases: ['step functions?'] }),
    S('bedrock', 'Bedrock', 'compute', 'BR', '$$', 'Modelos de IA generativa (Claude, Llama…) vía API', { to: ['s3', 'opensearch'], aliases: ['bedrock'] }),
    S('sagemaker', 'SageMaker', 'compute', 'SM', '$$$', 'Entrenar y desplegar modelos de ML propios', { to: ['s3'], aliases: ['sagemaker'] }),
    S('rekognition', 'Rekognition', 'compute', 'REK', '$', 'Análisis de imágenes y vídeo', { to: ['s3'], aliases: ['rekognition'] }),
    S('transcribe', 'Transcribe', 'compute', 'TRS', '$', 'Voz a texto', { to: ['s3'], aliases: ['transcribe'] }),
    S('mediaconvert', 'MediaConvert', 'compute', 'MC', '$$', 'Transcodificación de vídeo bajo demanda', { to: ['s3'], aliases: ['mediaconvert', 'transcodific'] }),
    S('iotcore', 'IoT Core', 'net', 'IoT', '$', 'Conexión MQTT segura de millones de dispositivos', { to: ['lambda', 'kinesis', 'dynamodb', 'timestream'], aliases: ['iot core', 'mqtt'] }),

    // ── Integración
    S('sqs', 'SQS', 'integ', 'SQS', '$', 'Colas de mensajes para desacoplar y absorber picos', { to: ['lambda', 'ecs'], aliases: ['\\bsqs\\b', 'colas?'] }),
    S('sns', 'SNS', 'integ', 'SNS', '$', 'Pub/sub y notificaciones (push, SMS, email)', { to: ['sqs', 'lambda'], aliases: ['\\bsns\\b'] }),
    S('eventbridge', 'EventBridge', 'integ', 'EB', '$', 'Bus de eventos entre servicios y SaaS', { to: ['lambda', 'sqs', 'stepfn'], aliases: ['eventbridge', 'bus de eventos'] }),
    S('scheduler', 'EventBridge Scheduler', 'integ', 'CRON', '$', 'Tareas programadas tipo cron sin servidores', { to: ['lambda', 'stepfn', 'ecs'], aliases: ['scheduler', '\\bcron\\b'] }),
    S('kinesis', 'Kinesis Data Streams', 'integ', 'KDS', '$$', 'Streaming de eventos en tiempo real', { to: ['lambda', 'firehose'], aliases: ['kinesis'] }),
    S('firehose', 'Data Firehose', 'integ', 'KDF', '$', 'Entrega de streams a S3, Redshift u OpenSearch', { to: ['s3', 'opensearch', 'redshift'], aliases: ['firehose'] }),
    S('msk', 'MSK (Kafka)', 'integ', 'MSK', '$$$', 'Apache Kafka gestionado', { to: ['lambda', 'ecs'], aliases: ['\\bmsk\\b', 'kafka'] }),
    S('ses', 'SES', 'integ', 'SES', '$', 'Envío de emails transaccionales y masivos', { aliases: ['\\bses\\b', 'simple email'] }),
    S('pinpoint', 'End User Messaging', 'integ', 'MSG', '$', 'SMS, push y WhatsApp a usuarios finales', { aliases: ['pinpoint'] }),
    S('dms', 'Database Migration Service', 'integ', 'DMS', '$$', 'Migración y replicación continua de bases de datos', { to: ['rds', 'aurora', 'dynamodb', 's3'], aliases: ['\\bdms\\b'] }),

    // ── Datos
    S('s3', 'S3', 'data', 'S3', '$', 'Almacenamiento de objetos ilimitado y barato', { aliases: ['\\bs3\\b', 'bucket'] }),
    S('dynamodb', 'DynamoDB', 'data', 'DDB', '$', 'NoSQL clave‑valor serverless, milisegundos a cualquier escala', { aliases: ['dynamo'] }),
    S('dax', 'DynamoDB DAX', 'data', 'DAX', '$$', 'Caché en memoria para DynamoDB (microsegundos)', { to: ['dynamodb'], aliases: ['\\bdax\\b'] }),
    S('rds', 'RDS (PostgreSQL/MySQL)', 'data', 'RDS', '$$', 'Base de datos relacional gestionada', { aliases: ['\\brds\\b', 'postgres', 'mysql', 'mariadb', 'sql server'] }),
    S('rdsreplica', 'RDS Read Replica', 'data', 'RR', '$$', 'Réplicas de solo lectura para repartir consultas', { aliases: ['read replica', 'replicas? de lectura'] }),
    S('aurora', 'Aurora', 'data', 'AUR', '$$', 'Relacional de alto rendimiento compatible MySQL/PostgreSQL', { aliases: ['aurora'] }),
    S('auroraserverless', 'Aurora Serverless v2', 'data', 'AUR‑S', '$$', 'Aurora que escala la capacidad automáticamente', { aliases: ['aurora serverless'] }),
    S('elasticache', 'ElastiCache (Valkey/Redis)', 'data', 'EC', '$$', 'Caché en memoria, sesiones y rankings', { aliases: ['elasticache', 'redis', 'valkey', 'memcached'] }),
    S('opensearch', 'OpenSearch', 'data', 'OS', '$$', 'Búsqueda full‑text, logs y vectores', { aliases: ['opensearch', 'elasticsearch', 'elastic search'] }),
    S('docdb', 'DocumentDB', 'data', 'DOC', '$$', 'Documentos compatible con MongoDB', { aliases: ['documentdb', 'mongo'] }),
    S('efs', 'EFS', 'data', 'EFS', '$$', 'Sistema de archivos compartido NFS', { aliases: ['\\befs\\b', 'nfs'] }),
    S('timestream', 'Timestream', 'data', 'TS', '$$', 'Base de datos de series temporales', { aliases: ['timestream', 'series temporales'] }),
    S('athena', 'Athena', 'data', 'ATH', '$', 'SQL directo sobre ficheros en S3', { to: ['s3', 'glue'], aliases: ['athena'] }),
    S('glue', 'Glue', 'data', 'GLU', '$$', 'ETL y catálogo de datos', { to: ['s3'], aliases: ['\\bglue\\b', '\\betl\\b'] }),
    S('redshift', 'Redshift', 'data', 'RS', '$$$', 'Data warehouse columnar', { aliases: ['redshift', 'data ?warehouse'] }),
    S('quicksight', 'QuickSight', 'data', 'QS', '$$', 'Dashboards e informes de negocio', { to: ['athena', 'redshift'], aliases: ['quicksight'] }),

    // ── Seguridad / Observabilidad / Operación (franja inferior)
    S('waf', 'WAF', 'ops', 'WAF', '$', 'Cortafuegos web: bots, inyección SQL, rate limiting', { guard: ['cloudfront', 'alb', 'apigw', 'appsync'], aliases: ['\\bwaf\\b', 'firewall', 'cortafuegos'] }),
    S('shield', 'Shield Advanced', 'ops', 'SHD', '$$$', 'Protección DDoS avanzada con equipo de respuesta', { guard: ['cloudfront', 'route53', 'alb', 'globalacc'], aliases: ['shield'] }),
    S('acm', 'Certificate Manager', 'ops', 'ACM', '', 'Certificados TLS gratuitos y renovados solos', { guard: ['cloudfront', 'alb', 'apigw'], aliases: ['\\bacm\\b', 'certificate manager'] }),
    S('secrets', 'Secrets Manager', 'ops', 'SEC', '$', 'Credenciales cifradas con rotación automática', { aliases: ['secrets manager', 'parameter store'] }),
    S('kms', 'KMS', 'ops', 'KMS', '$', 'Gestión de claves de cifrado', { aliases: ['\\bkms\\b'] }),
    S('iam', 'IAM / Identity Center', 'ops', 'IAM', '', 'Permisos mínimos, roles y acceso SSO', { aliases: ['\\biam\\b', 'identity center', '\\bsso\\b'] }),
    S('cloudwatch', 'CloudWatch', 'ops', 'CW', '$', 'Métricas, logs, alarmas y dashboards', { aliases: ['cloudwatch'] }),
    S('xray', 'X‑Ray / Application Signals', 'ops', 'XR', '$', 'Trazas distribuidas para encontrar cuellos de botella', { aliases: ['x ?ray', 'tracing', 'trazas'] }),
    S('cloudtrail', 'CloudTrail', 'ops', 'CT', '$', 'Auditoría de todas las acciones en la cuenta', { aliases: ['cloudtrail'] }),
    S('guardduty', 'GuardDuty', 'ops', 'GD', '$', 'Detección de amenazas con ML', { aliases: ['guardduty'] }),
    S('backup', 'AWS Backup', 'ops', 'BKP', '$', 'Copias de seguridad centralizadas y programadas', { aliases: ['aws backup'] }),
    S('drs', 'Elastic Disaster Recovery', 'ops', 'DRS', '$$', 'Réplica continua a otra región para recuperación', { aliases: ['disaster recovery'] }),
    S('codepipeline', 'CodePipeline / CodeBuild', 'ops', 'CI', '$', 'Integración y despliegue continuo', { guard: ['lambda', 'ecs', 'ec2asg', 'eks'], aliases: ['codepipeline', 'codebuild', 'codedeploy'] }),
    S('cdk', 'CDK / CloudFormation', 'ops', 'IaC', '', 'Infraestructura como código', { aliases: ['\\bcdk\\b', 'cloudformation', 'terraform'] }),
    S('costexplorer', 'Cost Explorer + Budgets', 'ops', '€', '', 'Visibilidad del gasto y alertas de presupuesto', { aliases: ['cost explorer', 'budgets'] }),
    S('computeopt', 'Compute Optimizer', 'ops', 'OPT', '', 'Recomienda tamaños correctos de instancias', { aliases: ['compute optimizer'] }),
    S('custom', 'Componente', 'compute', '◆', '', 'Componente propuesto por la IA')
  ];

  const opt = (id, title, services, why, pros = [], cons = [], extra = {}) =>
    ({ id, title, services, why, pros, cons, ...extra });

  // triggers: expresiones regulares sobre texto normalizado (minúsculas, sin tildes)
  // prefer:   palabras que, si han salido en la conversación, suben esa opción al primer puesto
  const PROBLEMS = [
    {
      id: 'scale', statement: 'La aplicación no soporta los picos de tráfico y se cae o se satura.', title: 'Picos de tráfico y escalado', req: 'El sistema debe escalar ante picos de carga',
      triggers: ['picos? de (trafico|carga|usuarios|visitas)', 'escal(ar|ado|abilidad)', 'se (cae|caen|colapsa|satura)', 'mucho trafico', 'black friday', 'no aguanta', 'muchos usuarios', 'demasiad[ao]s? peticiones', 'saturad[oa]'],
      ask: '¿Cuántos usuarios concurrentes esperáis en el pico y cuánto dura?',
      options: [
        opt('scale-asg', 'Balanceador + Auto Scaling', ['alb', 'ec2asg'], 'Añade instancias automáticamente según CPU o peticiones.', ['Control total', 'Bueno para apps monolíticas'], ['Arranque en minutos', 'Más mantenimiento'], { cost: '$$', prefer: ['ec2', 'servidor', 'monolito', 'maquina'] }),
        opt('scale-fargate', 'Contenedores en ECS Fargate', ['alb', 'ecs'], 'Escala tareas de contenedor sin gestionar servidores.', ['Sin servidores que parchear', 'Escala en segundos'], ['Requiere contenerizar'], { cost: '$$', prefer: ['docker', 'contenedor', 'microservicio'] }),
        opt('scale-lambda', 'Serverless: API Gateway + Lambda', ['apigw', 'lambda'], 'Escala de 0 a miles de peticiones por segundo de forma automática.', ['Pagas por uso', 'Cero administración'], ['Límite 15 min por ejecución', 'Arranques en frío'], { cost: '$', prefer: ['serverless', 'lambda', 'barato', 'sin servidor'] })
      ]
    },
    {
      id: 'slowdb', statement: 'La base de datos responde lenta y frena a toda la aplicación.', title: 'Base de datos lenta', req: 'Las consultas deben responder en milisegundos',
      triggers: ['(base de datos|bbdd|\\bbd\\b|consultas?|queries|query|mysql|postgres).{0,40}(lent|tarda|satur|colaps|no (da|aguanta|responde))', 'consultas? lentas?', 'cuello de botella', 'la base de datos no (da|puede|aguanta)', 'muchas lecturas'],
      ask: '¿Predominan las lecturas o las escrituras? ¿Qué consultas son las más lentas?',
      options: [
        opt('db-cache', 'Caché con ElastiCache', ['elasticache'], 'Guarda en memoria los resultados más pedidos y descarga la base de datos.', ['Respuestas en < 1 ms', 'Gran ahorro de lecturas'], ['Invalidar caché añade complejidad'], { cost: '$$', prefer: ['cache', 'redis', 'sesiones'] }),
        opt('db-replica', 'Réplicas de lectura', ['rdsreplica'], 'Reparte las consultas de lectura entre varias réplicas.', ['Sin cambiar el modelo de datos'], ['Lag de replicación', 'Coste por réplica'], { cost: '$$', prefer: ['lecturas', 'informes', 'reporting'] }),
        opt('db-aurora', 'Migrar a Aurora Serverless v2', ['auroraserverless'], 'Hasta 5× el rendimiento de MySQL y escala la capacidad sola.', ['Escala automático', 'Hasta 15 réplicas'], ['Migración necesaria'], { cost: '$$', prefer: ['mysql', 'postgres', 'migrar'] })
      ]
    },
    {
      id: 'relational', statement: 'Hace falta guardar datos estructurados con relaciones y transacciones.', title: 'Necesidad de base de datos relacional', req: 'Persistencia relacional con transacciones',
      triggers: ['base de datos relacional', 'necesitamos (una )?base de datos', '\\bsql\\b', 'transacciones', 'tablas relacionadas', 'joins?'],
      ask: '¿Qué volumen de datos y cuántas transacciones por segundo?',
      options: [
        opt('rel-rds', 'RDS PostgreSQL/MySQL Multi‑AZ', ['rds'], 'Relacional gestionada con copias automáticas y standby en otra zona.', ['Estándar y conocido', 'Backups automáticos'], ['Escalado vertical manual'], { cost: '$$' }),
        opt('rel-aurora', 'Aurora Serverless v2', ['auroraserverless'], 'Capacidad que sube y baja sola según la carga.', ['Ideal para carga variable'], ['Algo más caro en carga constante'], { cost: '$$', prefer: ['variable', 'picos', 'serverless'] })
      ]
    },
    {
      id: 'nosql', statement: 'Se necesita guardar muchos datos flexibles con acceso muy rápido por clave.', title: 'Datos flexibles / clave‑valor a gran escala', req: 'Acceso por clave con latencia baja a cualquier escala',
      triggers: ['nosql', 'clave.valor', 'sin esquema', 'documentos json', 'millones de (registros|eventos|escrituras)', 'carrito', 'sesiones de usuario'],
      options: [
        opt('nosql-ddb', 'DynamoDB', ['dynamodb'], 'NoSQL serverless con latencia de milisegundos a cualquier escala.', ['Sin servidores', 'Escala infinita'], ['Diseñar bien las claves de acceso'], { cost: '$' }),
        opt('nosql-docdb', 'DocumentDB (compatible MongoDB)', ['docdb'], 'Si ya usáis MongoDB y queréis mantener el modelo de documentos.', ['Migración sencilla desde Mongo'], ['Clúster siempre encendido'], { cost: '$$', prefer: ['mongo'] })
      ]
    },
    {
      id: 'files', statement: 'Los archivos de los usuarios (fotos, documentos) no tienen un almacenamiento adecuado.', title: 'Almacenamiento de archivos e imágenes', req: 'Guardar ficheros subidos por usuarios de forma duradera',
      triggers: ['(sub(ir|en|imos|ida)|almacenar|guardar|cargan?)( de)? (los |las |sus )?(archivos|ficheros|imagenes|fotos|videos|documentos|pdfs?|adjuntos)', 'archivos estaticos', 'imagenes', 'almacenamiento', 'disco (esta )?lleno', 'se llena el disco', 'disco se llena', 'nos quedamos sin (disco|espacio)'],
      ask: '¿Qué tamaño medio tienen los archivos y cada cuánto se consultan?',
      options: [
        opt('files-s3cf', 'S3 + CloudFront', ['s3', 'cloudfront'], 'Objetos en S3 servidos por la CDN con URLs firmadas.', ['Prácticamente ilimitado', 'Muy barato'], [], { cost: '$' }),
        opt('files-efs', 'EFS compartido', ['efs'], 'Sistema de archivos que montan varias instancias a la vez.', ['Sin cambiar el código que usa disco'], ['Más caro que S3'], { cost: '$$', prefer: ['disco', 'carpeta compartida', 'nfs', 'legacy'] })
      ]
    },
    {
      id: 'latency', statement: 'Los usuarios lejanos sufren una web lenta por la distancia.', title: 'Latencia para usuarios lejanos', req: 'Baja latencia para usuarios de distintas regiones',
      triggers: ['latencia', '(usuarios|clientes) en (todo el mundo|otros paises|america|asia|latam|latinoamerica|sudamerica|europa|estados unidos|mexico)', 'latinoamerica', '(carga|va|tarda) lent[oa] (la web|la pagina|la app)', 'la web (va|carga) lenta', 'global', 'internacional'],
      ask: '¿Dónde están geográficamente vuestros usuarios?',
      options: [
        opt('lat-cf', 'CDN con CloudFront', ['cloudfront'], 'Cachea contenido en más de 600 puntos de presencia.', ['Mejora inmediata de carga', 'Incluye protección DDoS básica'], [], { cost: '$' }),
        opt('lat-ga', 'Global Accelerator', ['globalacc'], 'Lleva el tráfico dinámico por la red troncal de AWS.', ['Ideal para APIs, juegos y TCP/UDP'], ['No cachea'], { cost: '$$', prefer: ['juego', 'tcp', 'udp', 'api'] }),
        opt('lat-r53', 'Route 53 con enrutado por latencia', ['route53'], 'Envía a cada usuario a la región más cercana (multirregión).', ['Base para multirregión'], ['Necesitas desplegar en varias regiones'], { cost: '$' })
      ]
    },
    {
      id: 'auth', statement: 'Hay que gestionar el registro y el inicio de sesión de forma segura.', title: 'Login y gestión de usuarios', req: 'Autenticación segura de usuarios',
      triggers: ['login', 'inicio de sesion', 'autenticacion', 'autentic', 'registro de usuarios', 'contrasenas?', '\\bmfa\\b', 'doble factor', 'iniciar sesion con google', 'oauth', 'jwt'],
      ask: '¿Necesitáis login social (Google/Apple) o empresarial (SAML)?',
      options: [
        opt('auth-cognito', 'Cognito User Pools', ['cognito'], 'Registro, login, MFA y login social gestionados.', ['Integración directa con API Gateway/ALB', 'Gratis hasta 10.000 usuarios activos/mes'], ['Personalización de UI limitada'], { cost: '$' })
      ]
    },
    {
      id: 'decouple', statement: 'Procesos pesados bloquean las peticiones o se pierden cuando fallan.', title: 'Procesos lentos o acoplados', req: 'Procesar tareas pesadas de forma asíncrona',
      triggers: ['asincron', 'desacopl', 'procesos? (pesados?|largos?|lentos?)', 'tarda (mucho|minutos)', 'cola', 'en segundo plano', 'background', 'reintent', 'se pierden (pedidos|mensajes|eventos)'],
      ask: '¿Qué pasa hoy si un proceso falla a mitad? ¿Se puede reintentar?',
      options: [
        opt('dec-sqs', 'Cola SQS + workers Lambda', ['sqs', 'lambda'], 'La petición encola el trabajo y responde al instante; los workers lo procesan.', ['Absorbe picos', 'Reintentos y cola de errores (DLQ)'], [], { cost: '$' }),
        opt('dec-sns', 'Fan‑out con SNS + SQS', ['sns', 'sqs'], 'Un evento llega a varios consumidores independientes.', ['Añadir consumidores sin tocar el emisor'], [], { cost: '$', prefer: ['varios', 'notificar', 'suscriptores'] }),
        opt('dec-eb', 'Bus de eventos EventBridge', ['eventbridge'], 'Arquitectura orientada a eventos con reglas y filtros.', ['Integración con SaaS', 'Reglas por contenido'], [], { cost: '$', prefer: ['eventos', 'microservicios'] })
      ]
    },
    {
      id: 'workflow', statement: 'Un proceso de negocio tiene varios pasos que hay que coordinar y reintentar.', title: 'Flujos de varios pasos', req: 'Orquestar procesos de negocio con varios pasos',
      triggers: ['flujo de trabajo', 'workflow', 'orquest', 'varios pasos', 'paso a paso', 'proceso de (pedido|compra|pago|alta)', 'saga', 'aprobacion'],
      options: [
        opt('wf-sfn', 'Step Functions', ['stepfn'], 'Máquina de estados visual con reintentos, esperas y compensaciones.', ['Visibilidad de cada ejecución', 'Sin código de orquestación'], [], { cost: '$' })
      ]
    },
    {
      id: 'realtime', statement: 'Los clientes necesitan recibir actualizaciones al instante.', title: 'Comunicación en tiempo real', req: 'Actualizaciones en tiempo real a los clientes',
      triggers: ['tiempo real', 'en directo', 'chat', 'notificaciones en vivo', 'websocket', 'push en vivo', 'actualizar(se)? (al instante|solo)'],
      ask: '¿Cuántas conexiones simultáneas y de qué tamaño son los mensajes?',
      options: [
        opt('rt-ws', 'API Gateway WebSocket + Lambda', ['apigwws', 'lambda', 'dynamodb'], 'Conexiones persistentes; DynamoDB guarda quién está conectado.', ['Serverless', 'Pago por mensaje'], ['Gestionar conexiones a mano'], { cost: '$' }),
        opt('rt-appsync', 'AppSync (GraphQL + suscripciones)', ['appsync'], 'Suscripciones en tiempo real gestionadas.', ['Menos código', 'Ideal para apps móviles'], ['Requiere GraphQL'], { cost: '$$', prefer: ['graphql', 'movil', 'app'] })
      ]
    },
    {
      id: 'streaming', statement: 'Llega un volumen muy alto de eventos que hay que ingerir en tiempo real.', title: 'Ingesta masiva de eventos', req: 'Ingerir flujos de eventos de alto volumen',
      triggers: ['streaming de (datos|eventos)', 'clickstream', 'telemetria', 'millones de eventos', 'eventos por segundo', 'ingesta', 'kafka'],
      options: [
        opt('st-kinesis', 'Kinesis Data Streams + Lambda', ['kinesis', 'lambda'], 'Streaming gestionado con orden por partición.', ['Serverless (modo on‑demand)'], [], { cost: '$$' }),
        opt('st-firehose', 'Firehose → S3 (data lake)', ['firehose', 's3'], 'Entrega directa y en lotes a S3 sin código.', ['Lo más simple', 'Barato'], ['Latencia de segundos/minutos'], { cost: '$' }),
        opt('st-msk', 'MSK (Kafka gestionado)', ['msk'], 'Si ya tenéis ecosistema Kafka.', ['Compatibilidad total'], ['Más caro y complejo'], { cost: '$$$', prefer: ['kafka'] })
      ]
    },
    {
      id: 'monitor', statement: 'No hay visibilidad: los fallos se descubren tarde o por los clientes.', title: 'Falta de visibilidad y alertas', req: 'Monitorizar y alertar ante errores',
      triggers: ['no sabemos (que|por que|cuando)', 'monitoriz', '\\blogs?\\b', 'alertas?', 'metricas', 'nos enteramos (tarde|por los clientes)', 'observabilidad', 'depurar', 'debug'],
      ask: '¿Qué métricas de negocio indican que algo va mal?',
      options: [
        opt('mon-cw', 'CloudWatch: logs, métricas y alarmas', ['cloudwatch'], 'Centraliza logs y crea alarmas que avisan por email/Slack.', ['Integrado con todo AWS'], [], { cost: '$' }),
        opt('mon-xray', 'CloudWatch + X‑Ray (trazas)', ['cloudwatch', 'xray'], 'Sigue cada petición entre servicios para ver dónde se pierde el tiempo.', ['Encuentra cuellos de botella'], [], { cost: '$', prefer: ['microservicios', 'lento', 'donde'] })
      ]
    },
    {
      id: 'attacks', statement: 'La aplicación recibe ataques, bots o tráfico malicioso.', title: 'Ataques, bots y DDoS', req: 'Proteger la aplicación frente a ataques',
      triggers: ['ataques?', 'ddos', '\\bbots?\\b', 'hackers?', 'inyeccion sql', 'scraping', 'nos han atacado', 'seguridad de la web', 'trafico malicioso', 'fuerza bruta'],
      ask: '¿Qué tipo de ataque habéis sufrido y contra qué endpoint?',
      options: [
        opt('atk-waf', 'WAF con reglas gestionadas', ['waf'], 'Bloquea inyección SQL, XSS, bots y limita peticiones por IP.', ['Reglas listas de AWS', 'Rate limiting'], [], { cost: '$' }),
        opt('atk-shield', 'WAF + Shield Advanced', ['waf', 'shield'], 'Protección DDoS avanzada con equipo de respuesta 24/7 y protección de costes.', ['Cobertura financiera ante DDoS'], ['~3.000 $/mes'], { cost: '$$$', prefer: ['ddos', 'grande', 'critico'] })
      ]
    },
    {
      id: 'secrets', statement: 'Las credenciales están en el código o sin protección.', title: 'Credenciales expuestas o en el código', req: 'Gestionar secretos de forma segura',
      triggers: ['contrasenas? (en el codigo|en claro|hardcode)', 'credenciales', 'secretos?', 'api keys?', 'claves? de (api|acceso)', '\\.env', 'variables de entorno'],
      options: [
        opt('sec-sm', 'Secrets Manager', ['secrets'], 'Secretos cifrados con rotación automática de contraseñas de BD.', ['Rotación automática'], ['0,40 $/secreto/mes'], { cost: '$' }),
        opt('sec-kms', 'Secrets Manager + KMS', ['secrets', 'kms'], 'Cifrado con tus propias claves y auditoría.', ['Cumplimiento normativo'], [], { cost: '$', prefer: ['cumplimiento', 'auditoria', 'rgpd', 'gdpr'] })
      ]
    },
    {
      id: 'containers', statement: 'La aplicación va en contenedores y necesita dónde ejecutarse.', title: 'Despliegue de contenedores', req: 'Ejecutar la aplicación en contenedores',
      triggers: ['docker', 'contenedor', 'kubernetes', 'k8s', 'microservicios', 'imagen de docker'],
      options: [
        opt('ct-fargate', 'ECS Fargate', ['ecs'], 'Contenedores sin servidores que gestionar.', ['Sencillo', 'Integración nativa'], [], { cost: '$$' }),
        opt('ct-eks', 'EKS', ['eks'], 'Kubernetes gestionado si ya usáis K8s.', ['Portabilidad', 'Ecosistema K8s'], ['Curva de aprendizaje', 'Coste del plano de control'], { cost: '$$$', prefer: ['kubernetes', 'k8s', 'helm'] }),
        opt('ct-apprunner', 'App Runner', ['apprunner'], 'Subes la imagen y obtienes una URL HTTPS que escala sola.', ['Cero configuración'], ['Menos control de red'], { cost: '$$', prefer: ['simple', 'rapido', 'pequeno'] })
      ]
    },
    {
      id: 'serverless', statement: 'El equipo no quiere gestionar ni mantener servidores.', title: 'Querer evitar gestionar servidores', req: 'Minimizar la operación de infraestructura',
      triggers: ['serverless', 'sin servidor', 'no queremos (gestionar|mantener) servidores', 'pagar (solo )?por (uso|lo que)', 'olvidarnos de los servidores'],
      options: [
        opt('sl-api', 'API Gateway + Lambda + DynamoDB', ['apigw', 'lambda', 'dynamodb'], 'El trío serverless clásico: cero servidores, pago por uso.', ['Coste casi cero en reposo'], [], { cost: '$' })
      ]
    },
    {
      id: 'cron', statement: 'Hay tareas que deben ejecutarse periódicamente.', title: 'Tareas programadas', req: 'Ejecutar procesos periódicos',
      triggers: ['\\bcron\\b', 'tareas? programadas?', 'cada (noche|dia|hora|semana|manana)', 'todas las noches', 'job nocturno', 'proceso nocturno', 'batch'],
      options: [
        opt('cron-sched', 'EventBridge Scheduler + Lambda', ['scheduler', 'lambda'], 'Programación tipo cron sin servidor encendido.', ['Barato', 'Reintentos'], ['Máximo 15 min por ejecución'], { cost: '$' }),
        opt('cron-ecs', 'Scheduler + tarea ECS', ['scheduler', 'ecs'], 'Para procesos largos que superan 15 minutos.', ['Sin límite de duración'], [], { cost: '$$', prefer: ['largo', 'horas', 'pesado'] })
      ]
    },
    {
      id: 'search', statement: 'Las búsquedas de texto son lentas o poco relevantes.', title: 'Búsqueda de texto', req: 'Búsqueda rápida y relevante',
      triggers: ['buscador', 'busqueda (de texto|full ?text|por texto)', 'autocomplet', 'busquedas lentas', 'filtrar productos', 'like %'],
      options: [
        opt('srch-os', 'OpenSearch (Serverless)', ['opensearch'], 'Búsqueda full‑text, facetas, autocompletado y vectores.', ['Relevancia y facetas'], ['Sincronizar desde la BD principal'], { cost: '$$' })
      ]
    },
    {
      id: 'analytics', statement: 'Se necesitan informes y análisis sin cargar la base de datos de producción.', title: 'Informes y analítica', req: 'Analizar datos sin afectar a producción',
      triggers: ['informes?', 'analitica', 'reporting', 'dashboard', '\\bbi\\b', 'business intelligence', 'data lake', 'cuadro de mando', 'kpis?'],
      options: [
        opt('an-lake', 'Data lake: S3 + Glue + Athena', ['s3', 'glue', 'athena'], 'SQL sobre ficheros en S3; pagas solo por consulta.', ['Muy barato', 'No toca producción'], [], { cost: '$' }),
        opt('an-rs', 'Redshift Serverless + QuickSight', ['redshift', 'quicksight'], 'Data warehouse con dashboards de negocio.', ['Rendimiento en grandes volúmenes'], ['Más caro'], { cost: '$$$', prefer: ['grande', 'terabytes', 'warehouse'] })
      ]
    },
    {
      id: 'ai', statement: 'Se quieren incorporar funciones de inteligencia artificial.', title: 'Funciones de IA', req: 'Incorporar capacidades de inteligencia artificial',
      triggers: ['inteligencia artificial', '\\bia\\b', 'chatbot', 'asistente virtual', '\\bllm\\b', 'generativa', 'machine learning', 'modelo predictivo', 'recomendaciones personalizadas', 'resumir documentos'],
      options: [
        opt('ai-bedrock', 'Bedrock (modelos fundacionales)', ['bedrock'], 'Accede a Claude y otros modelos por API, con RAG sobre tus datos.', ['Sin entrenar nada', 'Datos privados'], [], { cost: '$$' }),
        opt('ai-sm', 'SageMaker', ['sagemaker'], 'Entrena y despliega modelos propios.', ['Control total del modelo'], ['Requiere equipo de ML'], { cost: '$$$', prefer: ['entrenar', 'modelo propio', 'predictivo'] })
      ]
    },
    {
      id: 'email', statement: 'Hay que enviar emails, SMS o notificaciones a los usuarios.', title: 'Envío de emails y notificaciones', req: 'Comunicar con los usuarios',
      triggers: ['(enviar|mandar|envio de|mandamos|enviamos) (los |las |un |una )?(emails?|correos?|mails?|sms|notificaciones)', 'newsletter', 'notificaciones push', '\\bsms\\b', 'correos? de confirmacion', 'whatsapp'],
      options: [
        opt('em-ses', 'SES para emails', ['ses'], 'Emails transaccionales con alta entregabilidad.', ['0,10 $ por 1.000 emails'], [], { cost: '$' }),
        opt('em-sns', 'SNS / End User Messaging (push y SMS)', ['sns', 'pinpoint'], 'Push móvil, SMS y WhatsApp.', [], [], { cost: '$', prefer: ['push', 'sms', 'whatsapp', 'movil'] })
      ]
    },
    {
      id: 'ha', statement: 'Una caída deja el servicio parado o con riesgo de perder datos.', title: 'Alta disponibilidad y caídas', req: 'Disponibilidad ≥ 99,9 % y recuperación ante desastres',
      triggers: ['alta disponibilidad', 'caida', 'se cayo', 'se nos cayo', 'downtime', 'punto unico de fallo', 'redundancia', 'multi.?az', 'multi.?region', 'desastre', 'disponibilidad', '\\bsla\\b', 'perder datos'],
      ask: '¿Cuánto tiempo de caída (RTO) y de datos perdidos (RPO) es aceptable?',
      options: [
        opt('ha-maz', 'Multi‑AZ + balanceador', ['alb', 'rds'], 'Instancias y base de datos repartidas en varias zonas de disponibilidad.', ['Failover automático en la región'], [], { cost: '$$' }),
        opt('ha-backup', 'AWS Backup programado', ['backup'], 'Copias automáticas con retención y restauración probada.', ['Protege contra borrados y ransomware'], [], { cost: '$' }),
        opt('ha-dr', 'DR multirregión (Route 53 failover + DRS)', ['route53', 'drs'], 'Réplica continua a otra región con conmutación por DNS.', ['RTO de minutos'], ['Coste duplicado parcial'], { cost: '$$', prefer: ['region', 'desastre', 'rto'] })
      ]
    },
    {
      id: 'cost', statement: 'La factura de AWS es más alta de lo necesario.', title: 'Costes elevados', req: 'Reducir el coste mensual de AWS',
      triggers: ['(muy |demasiado )?car[oa]s?\\b', 'factura', 'costes?', 'gastamos (mucho|demasiado)', 'ahorrar', 'presupuesto', 'optimizar costes'],
      ask: '¿Qué servicios concentran la mayor parte de la factura?',
      options: [
        opt('cost-vis', 'Cost Explorer + Budgets', ['costexplorer'], 'Alertas cuando el gasto se desvía y desglose por servicio y etiqueta.', ['Visibilidad inmediata'], [], { cost: '' }),
        opt('cost-opt', 'Compute Optimizer + Savings Plans', ['computeopt'], 'Ajusta tamaños y compromete uso estable con hasta 72 % de descuento.', ['Gran ahorro en carga estable'], ['Compromiso de 1–3 años'], { cost: '' }),
        opt('cost-tip', 'Consejo: Graviton, Spot y apagar entornos', [], 'Instancias ARM Graviton (~20 % más baratas), Spot para trabajos tolerantes a fallos y apagar dev/test por la noche.', [], [], { cost: '', tip: true })
      ]
    },
    {
      id: 'hybrid', statement: 'Los sistemas de la oficina o del centro de datos propio deben conectarse con AWS.', title: 'Conexión con la red de la oficina', req: 'Conectar AWS con la infraestructura on‑premise',
      triggers: ['on ?prem', 'oficina', 'centro de datos', 'servidores propios', 'red (privada|corporativa)', 'conectar con (nuestra|la) red', 'hibrid'],
      options: [
        opt('hy-vpn', 'Site‑to‑Site VPN', ['onprem', 'vpn'], 'Túnel cifrado por Internet, listo en minutos.', ['Barato', 'Rápido de montar'], ['Ancho de banda variable'], { cost: '$' }),
        opt('hy-dx', 'Direct Connect', ['onprem', 'dx'], 'Enlace físico dedicado con latencia estable.', ['Hasta 100 Gbps'], ['Semanas de aprovisionamiento'], { cost: '$$$', prefer: ['ancho de banda', 'estable', 'mucho volumen'] })
      ]
    },
    {
      id: 'migration', statement: 'Hay que mover sistemas existentes a AWS con la mínima parada.', title: 'Migración a AWS', req: 'Migrar sistemas existentes con mínima parada',
      triggers: ['migr(ar|acion)', 'mover (todo )?a aws', 'pasar(nos)? a (la nube|aws)', 'lift and shift', 'desde (azure|google cloud|gcp|nuestro servidor)'],
      options: [
        opt('mig-dms', 'DMS para la base de datos', ['dms'], 'Replicación continua para migrar con casi cero downtime.', ['Mínima parada'], [], { cost: '$$' }),
        opt('mig-runner', 'Contenerizar y subir a App Runner', ['apprunner'], 'Para webs sencillas: imagen Docker → URL HTTPS.', ['Rapidísimo'], [], { cost: '$$' })
      ]
    },
    {
      id: 'cicd', statement: 'Los despliegues se hacen a mano y son lentos o arriesgados.', title: 'Despliegues manuales', req: 'Despliegues automáticos y reproducibles',
      triggers: ['despliegues? (manual|a mano)', 'desplegamos a mano', 'ci.?cd', 'pipeline', 'subimos por ftp', 'infraestructura como codigo', 'entornos de (prueba|staging)'],
      options: [
        opt('ci-pipe', 'CodePipeline + CodeBuild', ['codepipeline'], 'Construye y despliega en cada push a la rama principal.', ['Nativo AWS'], [], { cost: '$' }),
        opt('ci-iac', 'Infraestructura como código (CDK)', ['cdk'], 'Toda la arquitectura versionada en Git y replicable.', ['Entornos idénticos', 'Revisiones en PR'], [], { cost: '' })
      ]
    },
    {
      id: 'video', statement: 'Hay que procesar y servir vídeo de forma eficiente.', title: 'Vídeo y multimedia', req: 'Servir vídeo de forma eficiente',
      triggers: ['videos?', 'streaming de video', 'en directo', 'transcodific', 'directos'],
      options: [
        opt('vid-vod', 'VOD: S3 + MediaConvert + CloudFront', ['s3', 'mediaconvert', 'cloudfront'], 'Convierte a HLS en varias calidades y sirve por CDN.', ['Calidad adaptativa'], [], { cost: '$$' }),
        opt('vid-live', 'Directos con IVS', ['ivs'], 'Streaming en directo de baja latencia listo para usar.', ['Latencia < 5 s'], [], { cost: '$$', prefer: ['directo', 'live'] })
      ]
    },
    {
      id: 'iot', statement: 'Hay dispositivos o sensores que deben conectarse y enviar datos.', title: 'Dispositivos IoT', req: 'Conectar y gestionar dispositivos',
      triggers: ['\\biot\\b', 'sensores?', 'dispositivos conectados', 'mqtt', 'telemetria de (maquinas|dispositivos)'],
      options: [
        opt('iot-core', 'IoT Core + Timestream', ['iotcore', 'timestream'], 'MQTT seguro y series temporales para las lecturas.', [], [], { cost: '$$' })
      ]
    },
    {
      id: 'dns', statement: 'Falta dominio propio con HTTPS bien configurado.', title: 'Dominio y certificados HTTPS', req: 'Dominio propio con HTTPS',
      triggers: ['dominio', '\\bdns\\b', 'https', 'certificado', '\\bssl\\b', '\\btls\\b'],
      options: [
        opt('dns-r53', 'Route 53 + Certificate Manager', ['route53', 'acm'], 'DNS gestionado y certificados gratuitos que se renuevan solos.', ['Certificados gratis'], [], { cost: '$' })
      ]
    },
    {
      id: 'access', statement: 'Los permisos son demasiado amplios y no se sabe quién hace qué.', title: 'Permisos y accesos', req: 'Aplicar mínimo privilegio y auditoría',
      triggers: ['permisos', 'todos (somos|son) (admin|administradores)', 'cuenta root', 'quien ha (borrado|cambiado)', 'auditoria', 'cumplimiento', 'rgpd', 'gdpr'],
      options: [
        opt('acc-iam', 'IAM Identity Center + CloudTrail', ['iam', 'cloudtrail'], 'Acceso SSO con roles de mínimo privilegio y registro de todo.', ['Sabes quién hizo qué'], [], { cost: '$' }),
        opt('acc-gd', 'Añadir GuardDuty', ['guardduty'], 'Detecta accesos y comportamientos anómalos automáticamente.', [], [], { cost: '$' })
      ]
    }
  ];

  const byId = Object.fromEntries(SERVICES.map(s => [s.id, s]));
  const catById = Object.fromEntries(CATEGORIES.map(c => [c.id, c]));
  const problemById = Object.fromEntries(PROBLEMS.map(p => [p.id, p]));

  function normalize(t) {
    return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ');
  }


  // ───────── Estimación de costes (USD/mes, precios de lista aproximados en eu-central-1)
  // [pequeño, medio, grande]. Orientativo: no incluye capa gratuita ni descuentos, y la
  // transferencia de datos solo de forma aproximada.
  const SCALES = [
    { id: 's', name: 'Pequeño', desc: '< 1.000 usuarios/día · pruebas o MVP' },
    { id: 'm', name: 'Medio', desc: '10.000–50.000 usuarios/día' },
    { id: 'l', name: 'Grande', desc: '> 200.000 usuarios/día' }
  ];
  const PRICES = {
    route53: [1, 3, 15, 'Zona alojada + consultas DNS'],
    cloudfront: [5, 85, 500, 'Transferencia de salida de la CDN y peticiones'],
    globalacc: [25, 60, 250, 'Tarifa fija por acelerador + tráfico'],
    ivs: [50, 500, 3000, 'Horas de emisión y visualización'],
    alb: [22, 45, 120, 'Hora de balanceador + LCU'],
    nlb: [20, 40, 110, 'Hora de balanceador + NLCU'],
    apigw: [4, 35, 350, 'Por millón de peticiones'],
    apigwws: [2, 25, 200, 'Mensajes y minutos de conexión'],
    appsync: [5, 40, 300, 'Operaciones y minutos de conexión'],
    vpn: [40, 45, 90, 'Hora de conexión VPN + tráfico'],
    dx: [250, 300, 1000, 'Puerto dedicado + tráfico'],
    cognito: [0, 50, 500, 'Usuarios activos al mes'],
    lambda: [2, 20, 150, 'Invocaciones y GB‑segundo'],
    ecs: [36, 150, 600, 'vCPU y memoria de las tareas Fargate'],
    eks: [135, 320, 975, 'Plano de control (73 $) + nodos'],
    ec2asg: [25, 170, 700, 'Instancias Graviton bajo Auto Scaling'],
    apprunner: [25, 90, 350, 'vCPU y memoria activas'],
    stepfn: [1, 25, 200, 'Transiciones de estado'],
    bedrock: [20, 200, 2000, 'Tokens de entrada y salida del modelo'],
    sagemaker: [100, 600, 3000, 'Instancias de entrenamiento e inferencia'],
    rekognition: [5, 50, 500, 'Imágenes o minutos de vídeo analizados'],
    transcribe: [10, 150, 1500, 'Minutos de audio'],
    mediaconvert: [10, 150, 1500, 'Minutos de vídeo procesados'],
    iotcore: [5, 50, 400, 'Conexión y mensajes MQTT'],
    sqs: [1, 5, 50, 'Por millón de mensajes'],
    sns: [1, 5, 50, 'Publicaciones y entregas'],
    eventbridge: [1, 10, 100, 'Eventos publicados'],
    scheduler: [0, 1, 10, 'Invocaciones programadas'],
    kinesis: [30, 120, 600, 'Stream on‑demand + datos'],
    firehose: [5, 40, 300, 'GB ingeridos'],
    msk: [150, 600, 2500, 'Brokers Kafka + almacenamiento'],
    ses: [1, 10, 100, '0,10 $ por 1.000 emails'],
    pinpoint: [5, 50, 400, 'SMS y notificaciones'],
    dms: [30, 150, 600, 'Instancia de replicación (temporal)'],
    s3: [2, 25, 230, 'GB almacenados + peticiones'],
    dynamodb: [2, 30, 300, 'Lecturas/escrituras on‑demand + GB'],
    dax: [60, 250, 900, 'Nodos de caché'],
    rds: [30, 140, 900, 'Instancia + almacenamiento (Multi‑AZ en medio/grande)'],
    rdsreplica: [25, 100, 450, 'Instancia réplica'],
    aurora: [120, 250, 1100, 'Instancias + E/S + almacenamiento'],
    auroraserverless: [50, 180, 900, 'ACU consumidas + almacenamiento'],
    elasticache: [15, 100, 500, 'Nodos de caché'],
    opensearch: [35, 250, 1200, 'Nodos + almacenamiento'],
    docdb: [70, 300, 1200, 'Instancias + E/S'],
    efs: [10, 60, 300, 'GB almacenados'],
    timestream: [10, 60, 400, 'Escrituras, consultas y memoria'],
    athena: [2, 20, 150, '5 $ por TB escaneado'],
    glue: [10, 60, 400, 'Horas DPU de los trabajos'],
    redshift: [90, 400, 2000, 'RPU‑hora serverless'],
    quicksight: [24, 120, 600, 'Usuarios autores y lectores'],
    waf: [10, 25, 100, 'ACL + reglas + peticiones'],
    shield: [3000, 3000, 3000, 'Suscripción fija mensual'],
    acm: [0, 0, 0, 'Certificados públicos gratuitos'],
    secrets: [2, 5, 20, '0,40 $ por secreto + llamadas'],
    kms: [1, 5, 20, '1 $ por clave + peticiones'],
    iam: [0, 0, 0, 'Sin coste'],
    cloudwatch: [5, 40, 250, 'Logs, métricas y alarmas'],
    xray: [2, 15, 100, 'Trazas registradas'],
    cloudtrail: [0, 5, 30, 'Primer registro gratis; eventos de datos aparte'],
    guardduty: [5, 40, 250, 'Eventos analizados'],
    backup: [5, 40, 250, 'GB de copias'],
    drs: [25, 120, 600, 'Servidores replicados + almacenamiento'],
    codepipeline: [2, 10, 40, 'Pipelines + minutos de build'],
    cdk: [0, 0, 0, 'Sin coste'],
    costexplorer: [0, 1, 5, 'Budgets y consultas a la API'],
    computeopt: [0, 0, 0, 'Sin coste en su modo básico'],
    users: [0, 0, 0, ''], onprem: [0, 0, 0, ''], custom: [0, 0, 0, '']
  };
  // Cargos implícitos que aparecen al usar ciertos servicios
  const IMPLICIT = [
    { id: 'nat', name: 'NAT Gateway y transferencia', when: ['ec2asg', 'ecs', 'eks', 'apprunner', 'rds', 'aurora', 'auroraserverless', 'elasticache', 'opensearch', 'docdb', 'msk'], price: [35, 70, 250], desc: 'Salida a Internet desde subredes privadas' }
  ];
  const scaleIdx = sc => Math.max(0, ['s', 'm', 'l'].indexOf(sc));

  /** Estima la factura mensual de una lista de nodos del esquema */
  function estimate(nodes, scale) {
    const i = scaleIdx(scale);
    const items = [];
    const seen = new Set();
    for (const n of nodes) {
      const pr = PRICES[n.service]; if (!pr || seen.has(n.service)) continue;
      seen.add(n.service);
      if (pr[i] > 0 || n.service !== 'users') items.push({ id: n.service, name: (byId[n.service] || {}).name || n.service, cost: pr[i], note: pr[3] });
    }
    for (const x of IMPLICIT) if (x.when.some(w => seen.has(w))) items.push({ id: x.id, name: x.name, cost: x.price[i], note: x.desc, implicit: true });
    const list = items.filter(x => !['users', 'onprem', 'custom'].includes(x.id));
    const total = list.reduce((a, x) => a + x.cost, 0);
    return { total, items: list.sort((a, b) => b.cost - a.cost), scale: SCALES[i] };
  }

  return { CATEGORIES, SERVICES, PROBLEMS, byId, catById, problemById, normalize, SCALES, PRICES, estimate };
});
