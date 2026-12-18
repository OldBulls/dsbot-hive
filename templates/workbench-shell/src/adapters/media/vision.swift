import Foundation
import Vision

let request = VNRecognizeTextRequest()
request.recognitionLanguages = ["zh-Hans", "en-US"]
request.recognitionLevel = .accurate
do {
    try VNImageRequestHandler(url: URL(fileURLWithPath: CommandLine.arguments[1])).perform([request])
    let lines = request.results?.compactMap { $0.topCandidates(1).first?.string } ?? []
    print(lines.joined(separator: "\n"))
} catch {
    exit(1)
}
