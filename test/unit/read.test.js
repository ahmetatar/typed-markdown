// Reader API and combinators against src/ (IMPLEMENTATION.md sections 4 and 5).
import { test } from 'node:test'
import * as api from '../../src/index.js'
import { readSuite } from '../cases/read.cases.js'

readSuite(api, test)
