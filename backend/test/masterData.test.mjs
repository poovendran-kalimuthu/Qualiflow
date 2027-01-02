import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MasterReference } from '../src/models/MasterReference.js';
import { updateMasterReference } from '../src/controllers/taskController.js';

function createRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

const origFindById = MasterReference.findById;
const origFindOne = MasterReference.findOne;
const origUpdateOne = MasterReference.updateOne;

afterEach(() => {
  MasterReference.findById = origFindById;
  MasterReference.findOne = origFindOne;
  MasterReference.updateOne = origUpdateOne;
});

describe('MasterReference Update Controller', () => {
  it('updates a non-part master reference (vendor/device/parameter) without ReferenceError 500', async () => {
    const id = new mongoose.Types.ObjectId().toString();
    let saved = false;
    const fakeDoc = {
      _id: id,
      type: 'vendor',
      value: 'Old Vendor',
      normalizedValue: 'old vendor',
      save: async () => {
        saved = true;
      },
    };
    MasterReference.findById = async () => fakeDoc;
    MasterReference.findOne = async () => null;

    const req = {
      params: { id },
      body: { value: 'New Updated Vendor' },
      user: { email: 'admin@ikin.test', role: 'Administration' },
    };
    const res = createRes();
    let nextErr = null;
    await updateMasterReference(req, res, (err) => {
      nextErr = err;
    });

    assert.equal(nextErr, null);
    assert.equal(res.statusCode, 200);
    assert.equal(saved, true);
    assert.equal(res.body.data.value, 'New Updated Vendor');
  });

  it('validates and updates a part master reference alongside linkedValue (Part No)', async () => {
    const id = new mongoose.Types.ObjectId().toString();
    let saved = false;
    let partNumberUpserted = false;
    const fakeDoc = {
      _id: id,
      type: 'part',
      value: 'Latch Assembly',
      normalizedValue: 'latch assembly',
      linkedValue: 'PT-100',
      save: async () => {
        saved = true;
      },
    };
    MasterReference.findById = async () => fakeDoc;
    MasterReference.findOne = async () => null;
    MasterReference.updateOne = async () => {
      partNumberUpserted = true;
      return { acknowledged: true };
    };

    // Reject empty linkedValue on part with 400
    const badRes = createRes();
    await updateMasterReference(
      {
        params: { id },
        body: { value: 'Latch Assembly V2', linkedValue: '' },
        user: { email: 'admin@ikin.test', role: 'Administration' },
      },
      badRes,
      (err) => assert.fail(err)
    );
    assert.equal(badRes.statusCode, 400);
    assert.match(badRes.body.error, /Part No is required/);

    // Succeed cleanly when valid Part Name + Part No supplied
    const okRes = createRes();
    let nextErr = null;
    await updateMasterReference(
      {
        params: { id },
        body: { value: 'Latch Assembly V2', linkedValue: 'PT-200' },
        user: { email: 'admin@ikin.test', role: 'Administration' },
      },
      okRes,
      (err) => {
        nextErr = err;
      }
    );
    assert.equal(nextErr, null);
    assert.equal(okRes.statusCode, 200);
    assert.equal(saved, true);
    assert.equal(partNumberUpserted, true);
    assert.equal(okRes.body.data.value, 'Latch Assembly V2');
    assert.equal(okRes.body.data.linkedValue, 'PT-200');
  });
});
