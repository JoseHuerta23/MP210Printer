#import <React/RCTBridgeModule.h>

static NSString *const kAppGroupID       = @"group.com.josehuerta.mp210printer";
static NSString *const kPendingFilename  = @"pending_print.pdf";

@interface AppGroupBridge : NSObject <RCTBridgeModule>
@end

@implementation AppGroupBridge

RCT_EXPORT_MODULE()

/**
 * Copia el PDF del App Group al directorio temporal de la app y devuelve su
 * URI. La copia es necesaria porque PDFKit (y otras APIs de CoreGraphics)
 * tienen restricciones de sandbox más estrictas que NSFileManager: aunque
 * el proceso puede leer el archivo del App Group a nivel POSIX, PDFKit
 * rechaza paths fuera del sandbox propio de la app.
 */
RCT_EXPORT_METHOD(checkPendingPDF:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
    NSURL *container = [[NSFileManager defaultManager]
        containerURLForSecurityApplicationGroupIdentifier:kAppGroupID];

    if (!container) { resolve(nil); return; }

    NSURL *src = [container URLByAppendingPathComponent:kPendingFilename];
    if (![[NSFileManager defaultManager] fileExistsAtPath:src.path]) {
        resolve(nil);
        return;
    }

    // Copiar al directorio temporal de la app (sandbox propio → PDFKit puede abrirlo)
    NSURL *tmp  = [NSURL fileURLWithPath:NSTemporaryDirectory() isDirectory:YES];
    NSURL *dest = [tmp URLByAppendingPathComponent:kPendingFilename];

    [[NSFileManager defaultManager] removeItemAtURL:dest error:nil];

    // Leer el PDF como NSData y escribirlo al directorio temporal.
    // Usar NSData en lugar de copyItemAtURL evita problemas de URL encoding
    // y garantiza que el archivo resultante esté dentro del sandbox de la app
    // (PDFKit rechaza paths del App Group en iOS 17+).
    NSData *pdfData = [NSData dataWithContentsOfURL:src];
    if (!pdfData || pdfData.length == 0) {
        resolve(nil);
        return;
    }

    NSError *err = nil;
    BOOL ok = [pdfData writeToURL:dest options:NSDataWritingAtomic error:&err];

    if (ok) {
        resolve(dest.absoluteString);
    } else {
        resolve(nil);
    }
}

/**
 * Elimina tanto la copia temporal en el sandbox de la app como el archivo
 * original en el App Group.
 */
RCT_EXPORT_METHOD(clearPendingPDF:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
    // Borrar copia temporal del sandbox de la app
    NSURL *tmp  = [NSURL fileURLWithPath:NSTemporaryDirectory() isDirectory:YES];
    NSURL *dest = [tmp URLByAppendingPathComponent:kPendingFilename];
    [[NSFileManager defaultManager] removeItemAtURL:dest error:nil];

    // Borrar original del App Group
    NSURL *container = [[NSFileManager defaultManager]
        containerURLForSecurityApplicationGroupIdentifier:kAppGroupID];
    if (container) {
        NSURL *src = [container URLByAppendingPathComponent:kPendingFilename];
        [[NSFileManager defaultManager] removeItemAtURL:src error:nil];
    }

    resolve(nil);
}

+ (BOOL)requiresMainQueueSetup { return NO; }

@end
