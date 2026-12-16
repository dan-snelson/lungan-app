//
//  HelpView.sample.swift
//  Fixture for generate.test.mjs: a small HelpView that uses every helper the generator reads.
//

import SwiftUI

/// The addresses Help links to.
enum AppLinks {
    static let website = URL(string: "https://example.com/")!
    static let privacyPolicy = URL(string: "https://example.com/privacy.html")!
}

struct HelpView: View {
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                section("What it is") {
                    paragraph("A *tool* for \"quotable\" speeches.")
                }

                section("Getting a speech in", systemImage: "tray.and.arrow.down") {
                    topic("Import") {
                        steps([
                            "Tap + (on a Mac, the **+** button).",
                            "Save.",
                        ])
                        bullets([
                            "See [the site](https://example.com/) \u{2014} it\u{2019}s free.",
                            "A back\\slash and a tab:\there.",
                        ])
                        bullets([
                            "A second list right after the first.",
                            "+ and - change the text size.",
                        ])
                    }
                    /* A block comment between topics. */
                    topic("Short form", "One paragraph only.")
                    topic("Details") {
                        subhead("What gets filled in")
                        paragraph("""
                            First line of a multi-line literal,
                            second line \
                            joined to this one.
                            """)
                        note("Never changes the schedule.")
                    }
                    .padding(.top, 4)
                }

                section("iCloud Sync", systemImage: "icloud") {
                    Divider()
                    Text("Speeches sync through iCloud.")
                }

                paragraph("Read the [Privacy Policy](privacy-policy).", linkingTo: AppLinks.privacyPolicy)

                paragraph("[Lungan](website) on GitHub.com", linkingTo: AppLinks.website)
            }
            .textSelection(.enabled)
            .frame(maxWidth: 600, alignment: .leading)
        }
        #if os(macOS)
        .frame(minWidth: 420, minHeight: 400)
        #endif
    }

    private func paragraph(_ text: LocalizedStringKey) -> some View {
        Text(text)
    }
}
