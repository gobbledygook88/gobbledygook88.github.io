// Reads the words printed on a map image with macOS's Vision framework, for
// maps whose PDF has its names as outlines rather than text (the MTR's):
//
//   swift ocr.swift <png> <pixels per point>
//
// prints JSON: each line of text read, with each word's box, in points.
import AppKit
import Foundation
import Vision

let arguments = CommandLine.arguments
let scale = Double(arguments[2]) ?? 1
guard let image = NSImage(contentsOf: URL(fileURLWithPath: arguments[1])),
	let picture = image.cgImage(forProposedRect: nil, context: nil, hints: nil)
else { fatalError("Couldn't read \(arguments[1])") }
let (width, height) = (Double(picture.width), Double(picture.height))

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.recognitionLanguages = ["en-US"]
request.usesLanguageCorrection = false
try VNImageRequestHandler(cgImage: picture, options: [:]).perform([request])

func inPoints(_ box: CGRect) -> [Double] {
	[box.minX * width / scale, (1 - box.maxY) * height / scale, box.width * width / scale, box.height * height / scale]
}

var lines: [[String: Any]] = []
for observation in request.results ?? [] {
	guard let candidate = observation.topCandidates(1).first else { continue }
	let text = candidate.string
	var words: [[String: Any]] = []
	text.enumerateSubstrings(in: text.startIndex..<text.endIndex, options: .byWords) { word, range, _, _ in
		guard let word, let box = try? candidate.boundingBox(for: range)?.boundingBox else { return }
		words.append(["text": word, "box": inPoints(box)])
	}
	lines.append(["text": text, "box": inPoints(observation.boundingBox), "words": words])
}
print(String(data: try JSONSerialization.data(withJSONObject: lines), encoding: .utf8)!)
