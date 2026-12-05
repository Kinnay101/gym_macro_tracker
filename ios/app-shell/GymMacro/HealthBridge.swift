import Foundation
import HealthKit

/// Apple Health für die Web-App – Gegenstück zu android/…/HealthBridge.kt. Antworten im selben JSON-Format wie
/// Health Connect, damit js/healthConnect.js beides gleich verarbeitet (fromHealthConnect, nutritionRecords).
///
/// Unterschied zu Android: iOS verrät nicht, welche Lese-Rechte erlaubt wurden (Datenschutz). Nach der Abfrage
/// meldet status() darum alle Lese-Rechte als „granted“; nicht erlaubte Arten liefern einfach keine Daten.
final class HealthBridge {

    enum BridgeError: Error, CustomStringConvertible {
        case unavailable, badParams, notAllowed
        var description: String {
            switch self {
            case .unavailable: return "health data unavailable"
            case .badParams: return "bad params"
            case .notAllowed: return "write_nutrition not granted"
            }
        }
    }

    private let store = HKHealthStore()

    // MARK: - Datenarten

    private static func q(_ id: HKQuantityTypeIdentifier) -> HKQuantityType { HKQuantityType.quantityType(forIdentifier: id)! }
    private static let sleepType = HKCategoryType.categoryType(forIdentifier: .sleepAnalysis)!

    static let readTypes: Set<HKObjectType> = [
        q(.bodyMass), q(.bodyFatPercentage), q(.stepCount), q(.activeEnergyBurned), q(.distanceWalkingRunning),
        q(.distanceCycling), q(.distanceSwimming), q(.heartRate), q(.appleExerciseTime),
        HKObjectType.workoutType(), sleepType,
    ]

    /// Nährwerte, die geschrieben werden: Schlüssel im Datensatz der Web-App → Health-Art, Einheit
    private static let nutrients: [(key: String, type: HKQuantityType, unit: HKUnit)] = [
        ("kcal", q(.dietaryEnergyConsumed), .kilocalorie()),
        ("proteinG", q(.dietaryProtein), .gram()),
        ("carbsG", q(.dietaryCarbohydrates), .gram()),
        ("fatG", q(.dietaryFatTotal), .gram()),
        ("fiberG", q(.dietaryFiber), .gram()),
        ("sugarG", q(.dietarySugar), .gram()),
        ("sodiumG", q(.dietarySodium), .gram()),
        ("saturatedFatG", q(.dietaryFatSaturated), .gram()),
    ]
    static var writeTypes: Set<HKSampleType> { Set(nutrients.map { $0.type }) }

    /// Namen wie bei Health Connect („read_steps“ …), damit die Web-App dieselben Prüfungen nutzt
    private static let readNames = ["read_weight", "read_body_fat", "read_steps", "read_active_calories_burned",
                                    "read_distance", "read_exercise", "read_heart_rate", "read_sleep"]

    // MARK: - Rechte

    func status() async -> [String: Any] {
        guard HKHealthStore.isHealthDataAvailable() else { return ["available": false, "granted": [String]()] }
        let request = (try? await store.statusForAuthorizationRequest(toShare: Self.writeTypes, read: Self.readTypes)) ?? .unknown
        var granted: [String] = []
        if request == .unnecessary { granted += Self.readNames } // schon gefragt (Antwort bleibt geheim)
        if store.authorizationStatus(for: Self.nutrients[0].type) == .sharingAuthorized { granted.append("write_nutrition") }
        return ["available": true, "granted": granted]
    }

    func requestPermissions() async throws -> [String: Any] {
        guard HKHealthStore.isHealthDataAvailable() else { throw BridgeError.unavailable }
        try await store.requestAuthorization(toShare: Self.writeTypes, read: Self.readTypes)
        return await status()
    }

    // MARK: - Lesen

    /// { from, to } (ISO-Zeiten) → { days, weights, bodyFat, exercise, sleep } wie Health Connect
    func read(_ params: [String: Any]) async throws -> [String: Any] {
        guard HKHealthStore.isHealthDataAvailable() else { throw BridgeError.unavailable }
        guard let from = (params["from"] as? String).flatMap(Self.parseDate),
              let to = (params["to"] as? String).flatMap(Self.parseDate), from < to else { throw BridgeError.badParams }

        // Tagessummen: HealthKit rechnet Doppeltes (iPhone + Uhr) selbst heraus, wie in der Health-App
        let steps = await dailySums(.stepCount, .count(), from, to)
        let active = await dailySums(.activeEnergyBurned, .kilocalorie(), from, to)
        let distance = await dailySums(.distanceWalkingRunning, .meterUnit(with: .kilo), from, to)
        let exerciseMin = await dailySums(.appleExerciseTime, .minute(), from, to) // grüner Ring
        var days: [[String: Any]] = []
        for date in Set(steps.keys).union(active.keys).union(distance.keys).union(exerciseMin.keys).sorted() {
            var d: [String: Any] = ["date": date]
            if let v = steps[date] { d["steps"] = v }
            if let v = active[date] { d["activeKcal"] = v }
            if let v = distance[date] { d["distanceKm"] = v }
            if let v = exerciseMin[date] { d["exerciseMin"] = v }
            days.append(d)
        }

        let weights = await samples(Self.q(.bodyMass), from, to).compactMap { s -> [String: Any]? in
            guard let s = s as? HKQuantitySample, let v = finite(s.quantity.doubleValue(for: .gramUnit(with: .kilo))) else { return nil }
            return ["time": Self.iso(s.startDate), "kg": v]
        }
        let bodyFat = await samples(Self.q(.bodyFatPercentage), from, to).compactMap { s -> [String: Any]? in
            guard let s = s as? HKQuantitySample, let v = finite(s.quantity.doubleValue(for: .percent()) * 100) else { return nil }
            return ["time": Self.iso(s.startDate), "percent": v]
        }

        var exercise: [[String: Any]] = []
        for case let w as HKWorkout in await samples(HKObjectType.workoutType(), from, to) {
            var o: [String: Any] = [
                "start": Self.iso(w.startDate), "end": Self.iso(w.endDate),
                "type": Self.typeName(w), "title": (w.metadata?[HKMetadataKeyWorkoutBrandName] as? String) ?? "",
            ]
            if let v = finite(w.statistics(for: Self.q(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie())) { o["kcal"] = v }
            for id in [HKQuantityTypeIdentifier.distanceWalkingRunning, .distanceCycling, .distanceSwimming] {
                if let v = finite(w.statistics(for: Self.q(id))?.sumQuantity()?.doubleValue(for: .meterUnit(with: .kilo))), v > 0 {
                    o["km"] = v
                    break
                }
            }
            let bpm = HKUnit.count().unitDivided(by: .minute())
            if let v = finite(w.statistics(for: Self.q(.heartRate))?.averageQuantity()?.doubleValue(for: bpm)) { o["avgHr"] = v }
            exercise.append(o)
        }

        // Schlaf: jede Probe als eigene „Sitzung“ mit einer Phase (die Web-App fasst Nächte selbst zusammen und
        // zählt Überlappungen von iPhone und Uhr nur einmal). Nächte, die vor "from" beginnen, auch mitnehmen.
        var sleep: [[String: Any]] = []
        for case let s as HKCategorySample in await samples(Self.sleepType, from.addingTimeInterval(-16 * 3600), to) {
            let start = Self.iso(s.startDate), end = Self.iso(s.endDate)
            sleep.append(["start": start, "end": end, "stages": [["start": start, "end": end, "stage": Self.stageName(s.value)]]])
        }

        return ["days": days, "weights": weights, "bodyFat": bodyFat, "exercise": exercise, "sleep": sleep]
    }

    private func finite(_ v: Double?) -> Double? {
        guard let v = v, v.isFinite else { return nil }
        return v
    }

    /// Summe pro Kalendertag (Ortszeit). Fehler oder fehlende Rechte → leer (iOS meldet verweigerte Rechte nicht).
    private func dailySums(_ id: HKQuantityTypeIdentifier, _ unit: HKUnit, _ from: Date, _ to: Date) async -> [String: Double] {
        let start = Calendar.current.startOfDay(for: from)
        return await withCheckedContinuation { cont in
            let query = HKStatisticsCollectionQuery(
                quantityType: Self.q(id), quantitySamplePredicate: HKQuery.predicateForSamples(withStart: start, end: to),
                options: .cumulativeSum, anchorDate: start, intervalComponents: DateComponents(day: 1))
            query.initialResultsHandler = { _, results, _ in
                var out: [String: Double] = [:]
                results?.enumerateStatistics(from: start, to: to) { stats, _ in
                    if let v = stats.sumQuantity()?.doubleValue(for: unit), v.isFinite { out[Self.dayKey(stats.startDate)] = v }
                }
                cont.resume(returning: out)
            }
            store.execute(query)
        }
    }

    private func samples(_ type: HKSampleType, _ from: Date, _ to: Date) async -> [HKSample] {
        await withCheckedContinuation { cont in
            let query = HKSampleQuery(
                sampleType: type, predicate: HKQuery.predicateForSamples(withStart: from, end: to),
                limit: HKObjectQueryNoLimit,
                sortDescriptors: [NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)]) { _, results, _ in
                cont.resume(returning: results ?? [])
            }
            store.execute(query)
        }
    }

    /// Trainingsart mit den Namen von Health Connect (js/health.js workoutKind erkennt daraus Kraft/Cardio)
    private static func typeName(_ w: HKWorkout) -> String {
        let indoor = (w.metadata?[HKMetadataKeyIndoorWorkout] as? NSNumber)?.boolValue ?? false
        switch w.workoutActivityType {
        case .running: return indoor ? "running_treadmill" : "running"
        case .walking: return "walking"
        case .hiking: return "hiking"
        case .cycling: return indoor ? "biking_stationary" : "biking"
        case .swimming: return "swimming_pool"
        case .rowing: return "rowing"
        case .elliptical: return "elliptical"
        case .stairClimbing: return "stair_climbing"
        case .stairs: return "stair_climbing"
        case .traditionalStrengthTraining, .functionalStrengthTraining: return "strength_training"
        case .highIntensityIntervalTraining: return "high_intensity_interval_training"
        case .yoga: return "yoga"
        case .pilates: return "pilates"
        default: return "other"
        }
    }

    /// Schlafphasen mit den Namen von Health Connect; „Im Bett“ eigens (zählt nur, wenn es nichts Genaueres gibt)
    private static func stageName(_ value: Int) -> String {
        switch HKCategoryValueSleepAnalysis(rawValue: value) ?? .asleepUnspecified {
        case .inBed: return "in_bed"
        case .awake: return "awake"
        case .asleepCore: return "light"
        case .asleepDeep: return "deep"
        case .asleepREM: return "rem"
        default: return "sleeping"
        }
    }

    // MARK: - Mahlzeiten schreiben

    /// { upsert: [Datensätze aus nutritionRecords()], remove: [ids] } → { written, removed }
    /// Pro Mahlzeit und Nährwert eine Probe mit fester Kennung "<id>-<schlüssel>". Geänderte Mahlzeiten werden erst
    /// gelöscht und dann neu geschrieben – so bleibt kein alter Wert stehen. Löschen trifft nur Einträge dieser App.
    func writeNutrition(_ params: [String: Any]) async throws -> [String: Any] {
        guard store.authorizationStatus(for: Self.nutrients[0].type) == .sharingAuthorized else { throw BridgeError.notAllowed }
        let upsert = params["upsert"] as? [[String: Any]] ?? []
        let remove = (params["remove"] as? [String] ?? []).filter { $0.hasPrefix("gmt-") }

        var samples: [HKQuantitySample] = []
        var written = 0
        for o in upsert {
            guard let id = o["id"] as? String, id.hasPrefix("gmt-"),
                  let start = (o["start"] as? String).flatMap(Self.parseDate),
                  let end = (o["end"] as? String).flatMap(Self.parseDate), start <= end else { continue }
            var meta: [String: Any] = [HKMetadataKeySyncVersion: Int(Date().timeIntervalSince1970 * 1000)]
            if let name = o["name"] as? String, !name.isEmpty { meta[HKMetadataKeyFoodType] = String(name.prefix(200)) }
            var any = false
            for n in Self.nutrients {
                guard let v = (o[n.key] as? NSNumber)?.doubleValue, v.isFinite, v >= 0,
                      store.authorizationStatus(for: n.type) == .sharingAuthorized else { continue }
                var m = meta
                m[HKMetadataKeySyncIdentifier] = "\(id)-\(n.key)"
                samples.append(HKQuantitySample(type: n.type, quantity: HKQuantity(unit: n.unit, doubleValue: v),
                                                start: start, end: end, metadata: m))
                any = true
            }
            if any { written += 1 }
        }

        let ids = upsert.compactMap { $0["id"] as? String }.filter { $0.hasPrefix("gmt-") } + remove
        if !ids.isEmpty { try await deleteOwn(ids) }
        if !samples.isEmpty { try await store.save(samples) }
        return ["written": written, "removed": remove.count]
    }

    private func deleteOwn(_ ids: [String]) async throws {
        for n in Self.nutrients where store.authorizationStatus(for: n.type) == .sharingAuthorized {
            let pred = HKQuery.predicateForObjects(withMetadataKey: HKMetadataKeySyncIdentifier,
                                                   allowedValues: ids.map { "\($0)-\(n.key)" })
            _ = try await store.deleteObjects(of: n.type, predicate: pred)
        }
    }

    // MARK: - Zeit

    private static let isoFrac: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
    private static let isoPlain = ISO8601DateFormatter()
    private static let dayFormat: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = .current
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    static func parseDate(_ s: String) -> Date? { isoFrac.date(from: s) ?? isoPlain.date(from: s) }
    static func iso(_ d: Date) -> String { isoFrac.string(from: d) }
    static func dayKey(_ d: Date) -> String { dayFormat.string(from: d) }
}
