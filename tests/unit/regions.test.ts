import { describe, expect, it } from 'vitest';

import { gcpRegions, gcpSpannerRegions, gcpZones, spannerMultiRegionConfiguration } from '../../src/packages/gcp/constants';
import {
	assertGCPRegion,
	assertGCPSpannerLocationConfig,
	assertGCPSpannerMultiRegionLocationConfig,
	assertGCPSpannerRegionName,
	assertGCPZone,
	gcpPrimaryZone,
	gcpRandomZone,
	isGCPSpannerMultiRegionLocationConfig,
	isGCPSpannerRegionalLocationConfig,
	isGCPSpannerRegionName
} from '../../src/packages/gcp/regions';

const multiRegionNames = Object.keys(spannerMultiRegionConfiguration);

describe('GCP regions and zones', function() {
	it('accepts every listed region', function() {
		for (const region of gcpRegions) {
			expect(assertGCPRegion(region)).toBe(region);
		}
	});

	it('rejects a region that is not listed, and a value that is not a string', function() {
		expect(() => assertGCPRegion('mars-north1')).toThrow('mars-north1 is not a valid GCP region');
		expect(() => assertGCPRegion(42)).toThrow(TypeError);
	});

	it('accepts every listed zone', function() {
		for (const zones of Object.values(gcpZones)) {
			for (const zone of zones) {
				expect(assertGCPZone(zone)).toBe(zone);
			}
		}
	});

	it('rejects a zone outside its region, a zone of an unknown region, and a value that is not a string', function() {
		expect(() => assertGCPZone('us-central1-z')).toThrow('us-central1-z is not a valid GCP zone');
		expect(() => assertGCPZone('mars-north1-a')).toThrow('mars-north1 is not a valid GCP region');
		expect(() => assertGCPZone(undefined)).toThrow(TypeError);
	});

	it('gives the first listed zone of a region as its primary zone', function() {
		expect(gcpPrimaryZone('us-central1')).toBe(gcpZones['us-central1'][0]);
		expect(() => gcpPrimaryZone('mars-north1')).toThrow('mars-north1 is not a valid GCP region');
	});

	it('picks a zone of the region for a key, the same one every time', function() {
		const zones: readonly string[] = gcpZones['us-central1'];
		const picked = gcpRandomZone('database', 'us-central1');

		expect(zones).toContain(picked);
		expect(gcpRandomZone('database', 'us-central1')).toBe(picked);
		expect(() => gcpRandomZone('database', 'mars-north1')).toThrow('mars-north1 is not a valid GCP region');
	});

	it('spreads different keys across the zones of a region', function() {
		const picked = new Set(Array.from({ length: 50 }, (_, index) => gcpRandomZone(`key-${index}`, 'us-central1')));

		expect(picked.size).toBe(gcpZones['us-central1'].length);
	});
});

describe('Spanner locations', function() {
	it('recognizes the listed Spanner regions only', function() {
		for (const region of gcpSpannerRegions) {
			expect(isGCPSpannerRegionName(region)).toBe(true);
			expect(assertGCPSpannerRegionName(region)).toBe(region);
		}

		expect(isGCPSpannerRegionName('mars-north1')).toBe(false);
		expect(() => assertGCPSpannerRegionName('mars-north1')).toThrow('Invalid spanner region: mars-north1');
		expect(() => assertGCPSpannerRegionName(7)).toThrow(TypeError);
	});

	it('recognizes a regional configuration as "regional-" and a Spanner region', function() {
		const region = gcpSpannerRegions[0];

		expect(isGCPSpannerRegionalLocationConfig(`regional-${region}`)).toBe(true);
		expect(isGCPSpannerRegionalLocationConfig(region)).toBe(false);
		expect(isGCPSpannerRegionalLocationConfig('regional-mars-north1')).toBe(false);
	});

	it('recognizes the listed multi-region configurations only', function() {
		for (const name of multiRegionNames) {
			expect(isGCPSpannerMultiRegionLocationConfig(name)).toBe(true);
			expect(assertGCPSpannerMultiRegionLocationConfig(name)).toBe(name);
		}

		expect(isGCPSpannerMultiRegionLocationConfig('mars1')).toBe(false);
		expect(() => assertGCPSpannerMultiRegionLocationConfig('mars1')).toThrow('Invalid Spanner multi-region configuration name: mars1');
		expect(() => assertGCPSpannerMultiRegionLocationConfig(null)).toThrow(TypeError);
	});

	it('accepts a regional or a multi-region configuration as a location, and nothing else', function() {
		const regional = `regional-${gcpSpannerRegions[0]}`;
		const multiRegion = multiRegionNames[0];

		expect(assertGCPSpannerLocationConfig(regional)).toBe(regional);
		expect(assertGCPSpannerLocationConfig(multiRegion)).toBe(multiRegion);
		expect(() => assertGCPSpannerLocationConfig(gcpSpannerRegions[0])).toThrow('Invalid Spanner configuration input');
		expect(() => assertGCPSpannerLocationConfig(false)).toThrow(TypeError);
	});
});
