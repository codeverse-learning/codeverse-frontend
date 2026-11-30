import 'dart:js_interop';

import 'package:dartpad/dartpad.dart';

@JS('codeverseDartBridgeReady')
external set bridgeReady(JSBoolean value);

@JS('codeverseDartBridgeVersion')
external set bridgeVersion(JSString value);

@JS('codeverseCheckDartSDK')
external set checkDartSDK(JSFunction value);

Future<JSString> initializeSDK(String assetUrl) async {
  final sdk = DartPadSdk(
    assetBaseUrl: Uri.parse(assetUrl),
  );

  final worker = await sdk.dedicatedWorker();

  try {
    final version = await worker.version();
    return version.toString().toJS;
  } finally {
    await worker.close();
  }
}

void main() {
  bridgeVersion = '1.0.0'.toJS;

  checkDartSDK = ((JSString assetUrl) {
    return initializeSDK(assetUrl.toDart).toJS;
  }).toJS;

  bridgeReady = true.toJS;
}