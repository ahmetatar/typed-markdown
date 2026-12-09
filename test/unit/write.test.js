// Writer API against src/ (IMPLEMENTATION.md section 4, phase 4 record).
import { test } from 'node:test'
import * as api from '../../src/index.js'
import { writeSuite } from '../cases/write.cases.js'

writeSuite(api, test)
