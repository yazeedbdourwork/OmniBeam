Remove the background (File tools, ftools.js, 2026-12-09)

ort.wasm.min.js, ort-wasm-simd-threaded.mjs, ort-wasm-simd-threaded.wasm
  ONNX Runtime Web 1.31.1 (npm onnxruntime-web, WebAssembly build only), MIT License,
  Copyright (c) Microsoft Corporation. https://github.com/microsoft/onnxruntime
  The "sourceMappingURL" comment lines were taken out; nothing else changed.

u2netp.onnx
  U^2-Net small (u2netp), Apache License 2.0, Xuebin Qin et al.
  https://github.com/xuebinqin/U-2-Net (ONNX copy from https://github.com/danielgatis/rembg releases v0.0.0,
  sha256 309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8).
  Input 1x3x320x320 (RGB / max, ImageNet mean and std), first output = how much each point is in front.

Nothing is uploaded: the photo is read in the browser. These files are cached by the browser after the first use.

Blur faces and number plates, Sharpen and enlarge, Clean up the sound (File tools + photo editor, super3.js, 2026-12-14)

faces.onnx
  RetinaFace, MobileNet 0.25 backbone, MIT License. Weights from the "uniface" project (Yakhyokhuja Valikhujaev,
  MIT, https://github.com/yakhyo/uniface releases "weights", retinaface_mv1_0.25.onnx), trained after
  https://github.com/biubug6/Pytorch_Retinaface (MIT). Input 1x3xHxW BGR minus (104, 117, 123); outputs loc, conf,
  landmarks over RetinaFace priors (steps 8/16/32, sizes 16/32, 64/128, 256/512; variances 0.1, 0.2).

plates.onnx
  Licence plate finder YOLOv9-t 384 "end2end" (with NMS), MIT License, open-image-models by ankandrew
  (https://github.com/ankandrew/open-image-models releases "assets", yolo-v9-t-384-license-plates-end2end.onnx).
  Input 1x3x384x384 RGB / 255, letterboxed with grey 114; output N x [batch, x1, y1, x2, y2, class, score].

sharpen.onnx
  Real-ESRGAN "realesr-general-x4v3" (SRVGGNetCompact, 4x), BSD 3-Clause License, Xintao Wang et al.
  (https://github.com/xinntao/Real-ESRGAN releases v0.2.5.0, realesr-general-x4v3.pth "params"), written as ONNX
  (opset 13: Conv, PRelu, DepthToSpace CRD, nearest Resize, Add) without changing any weight.
  Input 1x3xhxw RGB 0..1, output 1x3x4hx4w.

rnnoise.wasm
  RNNoise (Jean-Marc Valin, Xiph.Org, BSD 3-Clause) built for the web by Jitsi (npm @jitsi/rnnoise-wasm 0.2.1,
  dist/rnnoise.wasm, Apache License 2.0), unchanged. Imports a.a (grow memory) and a.b (memcpy); exports c memory,
  d init, f rnnoise_create, g malloc, h rnnoise_destroy, i free, j rnnoise_process_frame (480 samples, 48 kHz).

Passport photo, and Remove the background for photos of people (super4.js, 2026-12-16)

person.onnx
  MediaPipe "Selfie multiclass segmentation" 256x256 (Google, Apache License 2.0,
  https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/
  selfie_multiclass_256x256.tflite), written as ONNX with tf2onnx 1.17 (--tflite) without changing any weight.
  Input 1x256x256x3 RGB 0..1, output 1x256x256x6 scores (background, hair, body skin, face skin, clothes, other):
  the person = 1 - softmax(background). faces.onnx's five face points place the head.

Find me in an event album (findme.js, 2026-12-17)

faceid.onnx
  SFace face recognition (OpenCV Zoo "face_recognition_sface_2021dec", Apache License 2.0, Yaoyao Zhong et al.,
  https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface). The float32 model (copy from npm
  maystar-facecompare 1.0.2 weights/sface.onnx, MIT package) with its weights stored as 8 bits by ONNX Runtime's
  quantize_dynamic (QUInt8; ConvInteger / MatMulInteger) after moving the initializers out of the graph inputs:
  9.9 MB instead of 38.7 MB, the same answers (cosine 0.98 to 0.99 against the float model). Input 1x3x112x112 RGB
  0..255 of a face turned upright with its five points (ArcFace template), output 128 numbers; the same person
  when the cosine of two faces' numbers is 0.36 or more. Faces are found with faces.onnx.

Magic eraser (super8.js, 2026-12-18)

erase.onnx
  MI-GAN inpainting, "migan_pipeline_v2" (Picsart AI Research, MIT License,
  https://github.com/Picsart-AI-Research/MI-GAN), copied unchanged from the npm package migan-onnx 1.0.0
  (models/migan_pipeline_v2.onnx). SHA-256 6f1f3530a1a2324b19752018ce756088b07973cda8d7d890034ace5c8a48c40b.
  Inputs: image 1x3xHxW uint8 RGB and mask 1x1xHxW uint8 (0 = fill this place, 255 = keep); output result
  1x3xHxW uint8. The pipeline crops and scales around the mask itself; super8.js only copies the filled pixels back.

Colour old photos (File tools, super9.js, 2026-12-18)

colour.onnx
  "Colorful Image Colorization" (ECCV 2016), Richard Zhang, Phillip Isola, Alexei A. Efros, BSD 2-Clause License,
  https://github.com/richzhang/colorization. Weights colorization_release_v2-9b330a0b.pth from the authors'
  download (sha256 9b330a0bae53f4ded77b1e23defbf78beaa09c10ebc4c4999e8e4f4a160b93f9), turned into ONNX (opset 17)
  and its weights made 8-bit (onnxruntime quantize_dynamic, QUInt8); sha256 of colour.onnx
  2883de510408c438984c7382bb138767a188e95e6879386f774581fe42f00c30.
  Input "l": 1x1x256x256 lightness 0-100 (CIE Lab L); output "ab": 1x2x256x256 colour (a, b).
