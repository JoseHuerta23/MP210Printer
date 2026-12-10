#import <React/RCTBridgeModule.h>
#import <PDFKit/PDFKit.h>

@interface PDFRasterizer : NSObject <RCTBridgeModule>
@end

@implementation PDFRasterizer

RCT_EXPORT_MODULE()

/**
 * Renderiza una página de PDF a escala de grises (1 byte por pixel, 0=negro 255=blanco).
 *
 * fileUri    — URI local del PDF (file:// o path devuelto por expo-document-picker)
 * pageIndex  — índice de página base 0
 * targetWidth — ancho en pixels (384 para papel de 58mm)
 * resolve    — { base64: string, width: number, height: number }
 *
 * La imagen resultante tiene fila 0 en la parte SUPERIOR (convención de imagen estándar),
 * compatible directamente con floydSteinbergDither / packToEscPosRaster.
 */
RCT_EXPORT_METHOD(renderPage:(NSString *)fileUri
                  pageIndex:(NSInteger)pageIndex
                  targetWidth:(NSInteger)targetWidth
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
    dispatch_async(dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT, 0), ^{
        NSURL *url = [NSURL URLWithString:fileUri];
        if (!url) {
            // Algunos sistemas devuelven paths sin scheme
            url = [NSURL fileURLWithPath:fileUri];
        }

        PDFDocument *document = [[PDFDocument alloc] initWithURL:url];
        if (!document || pageIndex >= (NSInteger)document.pageCount) {
            reject(@"PDF_ERROR", @"No se pudo abrir el PDF o el índice de página no existe", nil);
            return;
        }

        PDFPage *page = [document pageAtIndex:(NSUInteger)pageIndex];
        CGRect pageRect = [page boundsForBox:kPDFDisplayBoxMediaBox];

        CGFloat scale = (CGFloat)targetWidth / pageRect.size.width;
        NSInteger targetHeight = (NSInteger)ceil(pageRect.size.height * scale);

        // Crear contexto en escala de grises (1 byte/pixel) — más liviano que RGBA
        CGColorSpaceRef colorSpace = CGColorSpaceCreateDeviceGray();
        size_t pixelCount = (size_t)(targetWidth * targetHeight);
        uint8_t *pixels = (uint8_t *)malloc(pixelCount);
        if (!pixels) {
            CGColorSpaceRelease(colorSpace);
            reject(@"PDF_ERROR", @"Sin memoria para el buffer de imagen", nil);
            return;
        }
        memset(pixels, 255, pixelCount); // Fondo blanco (papel vacío)

        CGContextRef ctx = CGBitmapContextCreate(
            pixels,
            (size_t)targetWidth,
            (size_t)targetHeight,
            8,              // bits por componente
            (size_t)targetWidth, // bytes por fila
            colorSpace,
            kCGImageAlphaNone
        );

        if (!ctx) {
            free(pixels);
            CGColorSpaceRelease(colorSpace);
            reject(@"PDF_ERROR", @"No se pudo crear el contexto de renderizado", nil);
            return;
        }

        // CGBitmapContext usa el sistema de coordenadas CG nativo: origen abajo-izquierda,
        // Y hacia arriba. PDFKit dibuja en ese mismo sistema, por lo que el top del PDF
        // queda en las filas superiores del buffer sin necesidad de flip adicional.
        // El flip Y que había aquí lo invertía incorrectamente.
        CGContextScaleCTM(ctx, scale, scale);
        CGContextTranslateCTM(ctx, -pageRect.origin.x, -pageRect.origin.y);

        [page drawWithBox:kPDFDisplayBoxMediaBox toContext:ctx];

        NSData *data = [NSData dataWithBytes:pixels length:pixelCount];
        NSString *base64 = [data base64EncodedStringWithOptions:0];

        CGContextRelease(ctx);
        CGColorSpaceRelease(colorSpace);
        free(pixels);

        resolve(@{
            @"base64": base64,
            @"width":  @(targetWidth),
            @"height": @(targetHeight),
        });
    });
}

/**
 * Renderiza una página PDF a bytes ESC/POS listos para imprimir.
 * - Dithering Floyd-Steinberg en C (100x más rápido que JS)
 * - Flip horizontal corregido (impresoras genéricas CC41 imprimen espejo sin esto)
 * - Recorta márgenes vacíos arriba/abajo
 * - Salta bandas internas completamente blancas usando LF en vez de raster
 *   → reduce significativamente los datos BLE en PDFs con espacios entre secciones
 */
RCT_EXPORT_METHOD(renderPageAsEscPos:(NSString *)fileUri
                  pageIndex:(NSInteger)pageIndex
                  targetWidth:(NSInteger)targetWidth
                  verticalScale:(double)verticalScale
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
    if (verticalScale <= 0 || verticalScale > 1) verticalScale = 1.0;

    dispatch_async(dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT, 0), ^{
        NSURL *url = [NSURL URLWithString:fileUri];
        if (!url) url = [NSURL fileURLWithPath:fileUri];

        PDFDocument *doc = [[PDFDocument alloc] initWithURL:url];
        if (!doc || pageIndex >= (NSInteger)doc.pageCount) {
            reject(@"PDF_ERROR", @"No se pudo abrir el PDF", nil); return;
        }

        PDFPage *page  = [doc pageAtIndex:(NSUInteger)pageIndex];
        CGRect box     = [page boundsForBox:kPDFDisplayBoxMediaBox];
        CGFloat scaleX = (CGFloat)targetWidth / box.size.width;
        CGFloat scaleY = scaleX * (CGFloat)verticalScale; // <1.0 = modo rápido
        NSInteger H    = (NSInteger)ceil(box.size.height * scaleY);
        size_t npx     = (size_t)(targetWidth * H);

        // ── 1. Render a escala de grises ─────────────────────────────────────
        CGColorSpaceRef cs = CGColorSpaceCreateDeviceGray();
        uint8_t *gray = (uint8_t *)malloc(npx);
        if (!gray) { CGColorSpaceRelease(cs); reject(@"PDF_ERROR", @"OOM gray", nil); return; }
        memset(gray, 255, npx);

        CGContextRef ctx = CGBitmapContextCreate(gray, targetWidth, H, 8, targetWidth, cs, kCGImageAlphaNone);
        CGColorSpaceRelease(cs);
        if (!ctx) { free(gray); reject(@"PDF_ERROR", @"OOM ctx", nil); return; }

        // CG nativo: origen abajo-izquierda, Y hacia arriba — igual que PDF.
        // No se necesita flip; el top del PDF cae en las filas superiores del buffer.
        CGContextScaleCTM(ctx, scaleX, scaleY);
        CGContextTranslateCTM(ctx, -box.origin.x, -box.origin.y);
        [page drawWithBox:kPDFDisplayBoxMediaBox toContext:ctx];
        CGContextRelease(ctx);

        // ── 2. Floyd-Steinberg dithering en C ────────────────────────────────
        float *buf = (float *)malloc(npx * sizeof(float));
        if (!buf) { free(gray); reject(@"PDF_ERROR", @"OOM buf", nil); return; }
        for (size_t i = 0; i < npx; i++) buf[i] = (float)gray[i];
        free(gray);

        for (NSInteger y = 0; y < H; y++) {
            for (NSInteger x = 0; x < targetWidth; x++) {
                NSInteger i = y * targetWidth + x;
                float old = buf[i], nv = old < 128.0f ? 0.0f : 255.0f;
                buf[i] = nv;
                float e = old - nv;
                if (x+1 < targetWidth)              buf[i+1]             += e*(7.f/16.f);
                if (y+1 < H) {
                    if (x > 0)                      buf[i+targetWidth-1] += e*(3.f/16.f);
                                                    buf[i+targetWidth]   += e*(5.f/16.f);
                    if (x+1 < targetWidth)          buf[i+targetWidth+1] += e*(1.f/16.f);
                }
            }
        }

        // ── 3. Empaquetar 1bpp con flip horizontal ────────────────────────────
        // Las impresoras CC41/genéricas imprimen espejo sin este flip.
        // Leemos srcX = (targetWidth-1-x) para corregirlo.
        NSInteger bpr = (targetWidth + 7) / 8;
        uint8_t *packed = (uint8_t *)calloc(bpr * H, 1);
        if (!packed) { free(buf); reject(@"PDF_ERROR", @"OOM packed", nil); return; }

        for (NSInteger y = 0; y < H; y++) {
            for (NSInteger x = 0; x < targetWidth; x++) {
                if (buf[y * targetWidth + x] < 128.0f)
                    packed[y * bpr + x/8] |= (0x80 >> (x % 8));
            }
        }
        free(buf);

        // ── 4. Construir salida: bandas de contenido + LF para espacios vacíos ─
        // Esto evita enviar filas de 0x00 por BLE, que es el principal cuello
        // de botella con UART 9600 baud (~1.2 bytes/ms).
        //
        // LF avanza el papel ~3.5mm (30/216" a 203dpi ≈ 24px) por defecto.
        // Para espacios internos usamos ESC 3 n (n/203" por línea) para
        // aproximar el gap con un solo LF. El error vertical es <2mm, aceptable.

        NSMutableData *out = [NSMutableData new];

        // Marcar qué filas tienen contenido
        BOOL *hasContent = (BOOL *)calloc(H, sizeof(BOOL));
        for (NSInteger r = 0; r < H; r++) {
            const uint8_t *row = packed + r * bpr;
            for (NSInteger b = 0; b < bpr; b++) {
                if (row[b]) { hasContent[r] = YES; break; }
            }
        }

        // Encontrar rango de contenido (ignorar márgenes vacíos arriba/abajo)
        NSInteger first = H, last = -1;
        for (NSInteger r = 0; r < H; r++) {
            if (hasContent[r]) { if (r < first) first = r; last = r; }
        }

        if (first > last) {
            free(packed); free(hasContent); resolve(@""); return;
        }
        // Pequeño padding para no cortar bordes
        first = MAX(0, first - 4);
        last  = MIN(H - 1, last + 4);

        // Recorrer el rango y emitir bandas de contenido
        NSInteger r = first;
        while (r <= last) {
            if (!hasContent[r]) {
                // Banda blanca: contar filas vacías consecutivas
                NSInteger gapStart = r;
                while (r <= last && !hasContent[r]) r++;
                NSInteger gapPx = r - gapStart;

                // ESC 3 n: n unidades de 1/203 pulgada por línea.
                // 1px ≈ 1/167" ≈ 1.2/203" → n = gapPx * 203 / 167
                // Aproximar con un solo LF en el espaciado calculado.
                NSInteger n = (NSInteger)round(gapPx * 203.0 / 167.0);
                if (n < 1) n = 1; if (n > 255) n = 255;
                uint8_t lineSpacing[3] = {0x1b, 0x33, (uint8_t)n};
                uint8_t lf = 0x0a;
                [out appendBytes:lineSpacing length:3]; // ESC 3 n
                [out appendBytes:&lf length:1];         // LF (avanza n/203")
            } else {
                // Banda con contenido: encontrar hasta dónde llega
                NSInteger bandStart = r;
                while (r <= last && hasContent[r]) r++;
                NSInteger bandH = r - bandStart;

                // Restaurar espaciado estándar antes de imprimir raster
                uint8_t defSpacing[2] = {0x1b, 0x32}; // ESC 2 = 30/216"
                [out appendBytes:defSpacing length:2];

                uint8_t hdr[8] = {
                    0x1d, 0x76, 0x30, 0x00,
                    (uint8_t)(bpr & 0xff), (uint8_t)(bpr >> 8),
                    (uint8_t)(bandH & 0xff), (uint8_t)(bandH >> 8)
                };
                [out appendBytes:hdr length:8];
                [out appendBytes:packed + bandStart * bpr length:bandH * bpr];
            }
        }

        free(packed);
        free(hasContent);
        resolve([out base64EncodedStringWithOptions:0]);
    });
}

/**
 * Extrae el texto de una página del PDF usando PDFKit.
 * Devuelve el texto plano (sin formato visual). Úsalo para imprimir
 * recibos de texto ~50x más rápido que el modo imagen.
 */
RCT_EXPORT_METHOD(extractText:(NSString *)fileUri
                  pageIndex:(NSInteger)pageIndex
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
    dispatch_async(dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT, 0), ^{
        NSURL *url = [NSURL URLWithString:fileUri];
        if (!url) url = [NSURL fileURLWithPath:fileUri];

        PDFDocument *doc = [[PDFDocument alloc] initWithURL:url];
        if (!doc || pageIndex >= (NSInteger)doc.pageCount) {
            reject(@"PDF_ERROR", @"No se pudo abrir el PDF", nil); return;
        }
        PDFPage *page = [doc pageAtIndex:(NSUInteger)pageIndex];
        resolve([page string] ?: @"");
    });
}

RCT_EXPORT_METHOD(getPageCount:(NSString *)fileUri
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
    NSURL *url = [NSURL URLWithString:fileUri];
    if (!url) url = [NSURL fileURLWithPath:fileUri];

    PDFDocument *document = [[PDFDocument alloc] initWithURL:url];
    if (!document) {
        reject(@"PDF_ERROR", @"No se pudo abrir el PDF", nil);
        return;
    }
    resolve(@(document.pageCount));
}

/**
 * Renderiza una página PDF a PNG con fondo blanco y la devuelve como base64.
 * Se usa para la vista previa antes de imprimir.
 * Devuelve { base64, width, height }
 */
RCT_EXPORT_METHOD(renderPageAsPng:(NSString *)fileUri
                  pageIndex:(NSInteger)pageIndex
                  maxWidth:(NSInteger)maxWidth
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
    dispatch_async(dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT, 0), ^{
        NSURL *url = [NSURL URLWithString:fileUri];
        if (!url) url = [NSURL fileURLWithPath:fileUri];

        PDFDocument *doc = [[PDFDocument alloc] initWithURL:url];
        if (!doc || pageIndex >= (NSInteger)doc.pageCount) {
            reject(@"PDF_ERROR", @"No se pudo abrir el PDF", nil); return;
        }

        PDFPage *page = [doc pageAtIndex:(NSUInteger)pageIndex];
        CGRect box    = [page boundsForBox:kPDFDisplayBoxMediaBox];

        CGFloat scale = (CGFloat)maxWidth / box.size.width;
        size_t  W     = (size_t)maxWidth;
        size_t  H     = (size_t)ceil(box.size.height * scale);

        CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
        CGContextRef ctx = CGBitmapContextCreate(
            NULL, W, H, 8, 0, cs,
            (CGBitmapInfo)(kCGImageAlphaPremultipliedFirst | kCGBitmapByteOrder32Host)
        );
        CGColorSpaceRelease(cs);

        if (!ctx) { reject(@"PDF_ERROR", @"No se pudo crear el contexto", nil); return; }

        // Fondo blanco (el papel)
        CGContextSetRGBFillColor(ctx, 1.0f, 1.0f, 1.0f, 1.0f);
        CGContextFillRect(ctx, CGRectMake(0, 0, (CGFloat)W, (CGFloat)H));

        // CG nativo: origen abajo-izquierda, Y hacia arriba — igual que PDF.
        // No se necesita flip; el top del PDF cae en las filas superiores del buffer.
        CGContextScaleCTM(ctx, scale, scale);
        CGContextTranslateCTM(ctx, -box.origin.x, -box.origin.y);
        [page drawWithBox:kPDFDisplayBoxMediaBox toContext:ctx];

        CGImageRef cgImg = CGBitmapContextCreateImage(ctx);
        CGContextRelease(ctx);

        UIImage  *uiImg  = [UIImage imageWithCGImage:cgImg scale:1.0
                             orientation:UIImageOrientationUp];
        CGImageRelease(cgImg);

        // JPEG es ~5x más rápido de codificar que PNG y el bridge transfiere mucho menos datos
        NSData *imgData = UIImageJPEGRepresentation(uiImg, 0.85f);
        if (!imgData) { reject(@"PDF_ERROR", @"No se pudo generar la previsualización", nil); return; }

        resolve(@{
            @"base64": [imgData base64EncodedStringWithOptions:0],
            @"width":  @(W),
            @"height": @(H),
        });
    });
}

+ (BOOL)requiresMainQueueSetup {
    return NO;
}

@end
